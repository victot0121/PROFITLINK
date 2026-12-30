import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/SiteChrome.jsx";
import { RequireAuth } from "./components/RequireAuth.jsx";
import { HomePage } from "./pages/HomePage.jsx";
import { ProductDetailPage } from "./pages/ProductDetailPage.jsx";
import { ProductListPage } from "./pages/ProductListPage.jsx";
import { LoginPage } from "./pages/LoginPage.jsx";
import { RegisterPage } from "./pages/RegisterPage.jsx";
import { VerifyEmailPage } from "./pages/VerifyEmailPage.jsx";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage.jsx";
import { ResetPasswordPage } from "./pages/ResetPasswordPage.jsx";
import { PaymentCompletePage } from "./pages/PaymentCompletePage.jsx";
import { CustomerDashboardPage } from "./pages/CustomerDashboardPage.jsx";
import { CustomerPurchasesPage } from "./pages/CustomerPurchasesPage.jsx";
import { CustomerNotificationsPage } from "./pages/CustomerNotificationsPage.jsx";
import { CustomerSettingsPage } from "./pages/CustomerSettingsPage.jsx";
import { CustomerAffiliatePage } from "./pages/CustomerAffiliatePage.jsx";
import { ReferralLandingPage } from "./pages/ReferralLandingPage.jsx";
import { AffiliateLandingPage } from "./pages/AffiliateLandingPage.jsx";
import { VendorRegistrationPage } from "./pages/VendorRegistrationPage.jsx";
import { InfoPage } from "./pages/InfoPage.jsx";
import { SupportPage } from "./pages/SupportPage.jsx";
import { NotFoundPage } from "./pages/NotFoundPage.jsx";
import { AdminWorkspacePage } from "./pages/AdminWorkspacePage.jsx";
import { VendorWorkspacePage } from "./pages/VendorWorkspacePage.jsx";
import { AffiliateWorkspacePage } from "./pages/AffiliateWorkspacePage.jsx";

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/products" element={<ProductListPage />} />
        <Route path="/products/:id" element={<ProductDetailPage />} />
        <Route path="/r/:referralCode" element={<ReferralLandingPage />} />
        <Route path="/affiliates" element={<AffiliateLandingPage />} />
        <Route path="/vendors/register" element={<VendorRegistrationPage />} />
        <Route path="/customer" element={<RequireAuth><CustomerDashboardPage /></RequireAuth>} />
        <Route path="/customer/purchases" element={<RequireAuth><CustomerPurchasesPage /></RequireAuth>} />
        <Route path="/customer/notifications" element={<RequireAuth><CustomerNotificationsPage /></RequireAuth>} />
        <Route path="/customer/affiliate" element={<RequireAuth><CustomerAffiliatePage /></RequireAuth>} />
        <Route path="/customer/settings" element={<RequireAuth><CustomerSettingsPage /></RequireAuth>} />
        <Route path="/admin/*" element={<RequireAuth roles={["admin"]}><AdminWorkspacePage /></RequireAuth>} />
        <Route path="/vendor/*" element={<RequireAuth roles={["vendor"]}><VendorWorkspacePage /></RequireAuth>} />
        <Route path="/affiliate/*" element={<RequireAuth roles={["main-affiliate", "affiliate", "sub-affiliate", "third-party-affiliate"]}><AffiliateWorkspacePage /></RequireAuth>} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/payment/complete" element={<PaymentCompletePage />} />
        <Route path="/about" element={<InfoPage kind="about" />} />
        <Route path="/help" element={<InfoPage kind="help" />} />
        <Route path="/support" element={<SupportPage />} />
        <Route path="/terms" element={<InfoPage kind="terms" />} />
        <Route path="/privacy" element={<InfoPage kind="privacy" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Layout>
  );
}
