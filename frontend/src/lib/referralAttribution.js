const REFERRAL_STORAGE_KEY = "profitlink.referral-attribution";
export { REFERRAL_STORAGE_KEY };

function readReferralToken() {
  try {
    const stored = JSON.parse(localStorage.getItem(REFERRAL_STORAGE_KEY) || "null");
    if (stored?.token && stored.expiresAt > Date.now()) return stored.token;
    localStorage.removeItem(REFERRAL_STORAGE_KEY);
  } catch {
    localStorage.removeItem(REFERRAL_STORAGE_KEY);
  }
  return null;
}
export { readReferralToken };
