import { createServer, type Server } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadEnv } from "./env.ts";
import { platformSmtpConfig, SmtpMailer } from "./mail.ts";

/** A minimal SMTP server that keeps the last message it received. */
function fakeSmtp() {
  const received: { from: string; to: string; data: string }[] = [];
  const server = createServer((socket) => {
    let from = "";
    let to = "";
    let data: string | null = null;
    socket.write("220 fake ESMTP\r\n");
    socket.on("data", (chunk) => {
      for (const line of chunk.toString().split("\r\n")) {
        if (data !== null) {
          if (line === ".") {
            received.push({ from, to, data });
            data = null;
            socket.write("250 queued\r\n");
          } else data += `${line}\n`;
          continue;
        }
        if (!line) continue;
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO" || cmd === "HELO") socket.write("250 fake\r\n");
        else if (cmd === "MAIL") (from = line, socket.write("250 ok\r\n"));
        else if (cmd === "RCPT") (to = line, socket.write("250 ok\r\n"));
        else if (cmd === "DATA") (data = "", socket.write("354 go\r\n"));
        else if (cmd === "QUIT") (socket.write("221 bye\r\n"), socket.end());
        else socket.write("250 ok\r\n");
      }
    });
  });
  return { server, received };
}

describe("Operant's own mail server", () => {
  const smtp = fakeSmtp();
  let port = 0;
  beforeAll(() => new Promise<void>((r) => smtp.server.listen(0, "127.0.0.1", () => ((port = (smtp.server.address() as { port: number }).port), r()))));
  afterAll(() => new Promise<void>((r) => (smtp.server as Server).close(() => r())));

  it("reads SMTP settings from the environment, with sensible defaults", () => {
    const base = { SESSION_SECRET: "x".repeat(32) };
    expect(platformSmtpConfig(loadEnv(base))).toBeNull();
    expect(platformSmtpConfig(loadEnv({ ...base, SMTP_HOST: "smtp.gmail.com", SMTP_PORT: "465" }))).toMatchObject({ port: 465, security: "ssl" });
    expect(platformSmtpConfig(loadEnv({ ...base, SMTP_HOST: "smtp.example.com" }))).toMatchObject({ port: 587, security: "starttls" });
    expect(() => loadEnv({ ...base, SMTP_PORT: "nope" })).toThrow();
    // SMTP_PASS works as well as SMTP_PASSWORD.
    expect(platformSmtpConfig(loadEnv({ ...base, SMTP_HOST: "smtp.hostinger.com", SMTP_USER: "a@b.test", SMTP_PASS: "secret" }))).toMatchObject({ user: "a@b.test", password: "secret" });
    expect(platformSmtpConfig(loadEnv({ ...base, SMTP_HOST: "h", SMTP_PASS: "old", SMTP_PASSWORD: "new" }))?.password).toBe("new");
  });

  it("sends through it", async () => {
    const mailer = new SmtpMailer({ host: "127.0.0.1", port, security: "none" }, "Operant <no-reply@example.test>");
    await mailer.send({ to: "asha@example.test", subject: "123456 is your Operant code", html: "<p>Hi</p>", text: "Hi" });
    const last = smtp.received.at(-1)!;
    expect(last.from).toContain("no-reply@example.test");
    expect(last.to).toContain("asha@example.test");
    expect(last.data).toContain("Subject: 123456 is your Operant code");
  });
});
