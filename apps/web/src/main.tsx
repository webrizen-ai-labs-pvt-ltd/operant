import "@fontsource-variable/dm-sans";
import "@fontsource-variable/geist-mono";
import "./styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import { PublicInvoicePage } from "./pages/finance/public-invoice.tsx";
import { ForgotPasswordPage, SetPasswordPage } from "./pages/set-password.tsx";
import { SignInPage } from "./pages/sign-in.tsx";
import { router } from "./router.tsx";

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true, staleTime: 30_000 } },
});

// The signed-out landing page lives outside the app shell (no session to load).
const isSignedOut = window.location.pathname === "/signed-out";
// Client-facing document links work without signing in.
const isPublicInvoice = window.location.pathname.startsWith("/i/");
// Email and password accounts: choose a password from a link, or ask for a reset link.
const path = window.location.pathname;
const signedOutPage =
  path === "/set-password" ? <SetPasswordPage /> : path === "/forgot-password" ? <ForgotPasswordPage /> : isSignedOut ? <SignInPage variant="signed-out" /> : null;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {isPublicInvoice ? <PublicInvoicePage /> : (signedOutPage ?? <RouterProvider router={router} />)}
      <Toaster theme="system" position="bottom-right" toastOptions={{ className: "!font-sans" }} />
    </QueryClientProvider>
  </StrictMode>,
);
