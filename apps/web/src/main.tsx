import "@fontsource-variable/dm-sans";
import "@fontsource-variable/geist-mono";
import "./styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import { PublicInvoicePage } from "./pages/finance/public-invoice.tsx";
import { AcceptInvitePage, ForgotPasswordPage, ResetPasswordPage, SignUpPage } from "./pages/auth-pages.tsx";
import { SignInPage } from "./pages/sign-in.tsx";
import { router } from "./router.tsx";

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true, staleTime: 30_000 } },
});

// Sign-in pages live outside the app shell (no session to load).
const AUTH_PAGES: Record<string, () => React.ReactNode> = {
  "/signed-out": () => <SignInPage variant="signed-out" />,
  "/sign-up": () => <SignUpPage />,
  "/forgot-password": () => <ForgotPasswordPage />,
  "/reset-password": () => <ResetPasswordPage />,
  "/accept-invite": () => <AcceptInvitePage />,
};
const AuthPage = AUTH_PAGES[window.location.pathname];
// Client-facing document links work without signing in.
const isPublicInvoice = window.location.pathname.startsWith("/i/");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {isPublicInvoice ? <PublicInvoicePage /> : AuthPage ? <AuthPage /> : <RouterProvider router={router} />}
      <Toaster theme="system" position="bottom-right" toastOptions={{ className: "!font-sans" }} />
    </QueryClientProvider>
  </StrictMode>,
);
