const messages: Record<string, string> = {
  // Connection and backend health
  ERR_DATABASE_UNAVAILABLE: 'We can’t reach DE RIDE right now. Please try again shortly.',
  ERR_DATABASE_QUERY: 'DE RIDE could not complete that request. Please try again.',
  ERR_RATE_LIMITED: 'Too many attempts in a short time. Please wait a moment and try again.',
  ERR_NOT_FOUND: 'We couldn’t find what you were looking for.',
  ERR_UNAUTHORIZED: 'Your session has ended. Sign in again to continue.',
  ERR_FORBIDDEN: 'Your account doesn’t have access to this action.',
  ERR_ROLE_FORBIDDEN: 'Your current role can’t use this action. Switch workspace or contact support.',
  ERR_INVALID_REQUEST: 'Some details are missing or invalid. Review the form and try again.',
  ERR_INVALID_REGISTRATION: 'Please review your details and make sure each field is valid.',

  // Authentication
  ERR_AUTH_INVALID_CREDENTIALS: 'That email and password combination didn’t match. Check them and try again.',
  ERR_INVALID_CREDENTIALS: 'That email and password combination didn’t match. Check them and try again.',
  ERR_OTP_INVALID_OR_EXPIRED: 'That verification code has expired or is incorrect. Request a new code and try again.',
  ERR_OTP_REQUEST_RATE_LIMITED: 'You’ve reached the verification-code request limit for this email. Wait for the timer before requesting another code.',
  ERR_OTP_ATTEMPTS_EXCEEDED: 'Too many incorrect codes were entered. Request a new code when the resend timer allows it.',
  ERR_LOGIN_RATE_LIMITED: 'Too many sign-in attempts. Please wait a moment and try again.',
  ERR_EMAIL_ALREADY_REGISTERED: 'An account already uses this email. Sign in or use a different email address.',
  ERR_PHONE_ALREADY_REGISTERED: 'An account already uses this phone number. Sign in or use a different number.',
  ERR_EMAIL_DELIVERY_FAILED: 'Your registration is saved, but we could not send the verification code. Please retry from the verification screen or contact support if it keeps happening.',
  ERR_EMAIL_VERIFICATION_REQUIRED: 'Verify your email address before continuing with this action.',
  ERR_IDEMPOTENCY_KEY_REQUIRED: 'This request needs a fresh checkout attempt. Please try again.',
  ERR_USER_NOT_FOUND: 'We couldn’t find that account. Check the details and try again.',

  // Payments, wallet and refunds
  ERR_PAYMENT_SERVICE_NOT_CONFIGURED: 'Payments are temporarily unavailable. Your account has not been charged.',
  ERR_PAYSTACK_INITIALIZE_FAILED: 'We couldn’t start checkout. Please try again or choose wallet payment.',
  ERR_PAYMENT_NOT_SETTLED: 'Your payment is still being confirmed. If you were charged, check your transactions in a moment.',
  ERR_PAYMENT_NOT_FOUND: 'We couldn’t find that payment. Check the reference and try again.',
  ERR_WALLET_BALANCE_INSUFFICIENT: 'Your wallet balance is too low for this purchase. Add funds or choose another payment method.',
  ERR_REFUND_WINDOW_INVALID: 'This refund is not available yet. Check the trip time and try again at the correct stage.',
  ERR_WITHDRAWAL_AMOUNT_INVALID: 'Enter a withdrawal amount from ₦1,000 to ₦5,000,000.',
  ERR_WALLET_PIN_REQUIRED: 'Enter your withdrawal PIN to continue.',
  ERR_WALLET_PIN_INVALID: 'That withdrawal PIN is incorrect.',
  ERR_WALLET_PIN_POLICY: 'Enter a 4–6 digit withdrawal PIN.',
  ERR_WALLET_PIN_NOT_SET: 'Set a withdrawal PIN before withdrawing, locking, or unlocking your wallet.',
  ERR_WALLET_PIN_LOCKED: 'Too many incorrect PIN attempts. Withdrawals are paused for 15 minutes.',
  ERR_WALLET_LOCKED: 'This wallet is locked. Unlock it before withdrawing funds.',
  ERR_WALLET_PIN_SAVE_FAILED: 'Your withdrawal PIN could not be saved. Please try again.',
  ERR_WALLET_LOCK_FAILED: 'The wallet lock could not be changed. Please try again.',
  ERR_PASSWORD_INVALID: 'That account password is incorrect.',
  ERR_BANK_LIST_UNAVAILABLE: 'The bank list is temporarily unavailable. Please try again shortly.',
  ERR_BANK_DETAILS_INVALID: 'Enter a valid 10-digit account number and select a bank.',
  ERR_BANK_RESOLUTION_FAILED: 'That bank account could not be verified. Check the details and try again.',
  ERR_TRANSFER_RECIPIENT_FAILED: 'We could not prepare that bank recipient. Please try again.',
  ERR_BANK_ACCOUNT_NOT_FOUND: 'Choose a saved bank account before withdrawing.',
  ERR_BANK_ACCOUNT_NOT_VERIFIED: 'Verify that bank account before withdrawing.',
  ERR_BANK_ACCOUNT_SAVE_FAILED: 'That bank account could not be saved. Please try again.',
  ERR_WITHDRAWAL_NOT_FOUND: 'We could not find that withdrawal request.',
  ERR_WITHDRAWAL_NOT_PENDING: 'This withdrawal can no longer be reviewed.',
  ERR_WITHDRAWAL_DECISION_INVALID: 'Choose approve or reject before continuing.',
  ERR_WITHDRAWAL_REASON_REQUIRED: 'Record a reason of at least five characters when rejecting a withdrawal.',
  ERR_WITHDRAWAL_PROVIDER_UNAVAILABLE: 'Bank payouts are temporarily unavailable. No new transfer was submitted.',
  ERR_RIDER_JOB_CANCEL_FORBIDDEN: 'Only the passenger, assigned rider, or an administrator can change this order.',
  ERR_RIDER_JOB_CANCEL_INVALID: 'This order can no longer be cancelled or released.',
  ERR_RIDER_JOB_UPDATE_FAILED: 'The order could not be updated. Please try again.',
  ERR_REFUND_ALREADY_REQUESTED: 'A refund for this order has already been recorded.',

  // Seats, trips and cooldowns
  ERR_SEAT_ALREADY_LOCKED: 'That seat was just taken. Choose another seat and try again.',
  ERR_SEAT_UNAVAILABLE: 'That seat cannot be sold right now. Choose another seat.',
  ERR_CAPACITY_COOLDOWN_ACTIVE: 'This trip was updated recently. Wait for the countdown to finish before editing again.',
  ERR_TRIP_NOT_FOUND_OR_FORBIDDEN: 'We couldn’t find that trip, or you don’t have access to it.',
  ERR_TRIP_UNAVAILABLE: 'This trip is no longer available for that action.',
  ERR_CHAT_WINDOW_EXPIRED: 'This chat has expired after arrival. New messages can no longer be sent.',
  ERR_CHAT_UNAVAILABLE: 'Chat is not available for this trip right now.',
  ERR_INVALID_MESSAGE: 'Enter a message or attach an image before sending.',
  ERR_INVALID_ESCALATION: 'Add a category and a short description before reporting an issue.',
  ERR_ESCALATION_UNAVAILABLE: 'We couldn’t open an urgent report just now. Please try again or contact support.',
  ERR_TRIP_ACCESS_DENIED: 'You do not have access to this trip chat.',

  // Roles, riders and KYC
  ERR_ROLE_PLAN_RESTRICTED: 'That plan is only available to passengers. Choose a plan for your role instead.',
  ERR_ROLE_PLAN_NOT_FOUND: 'We couldn’t find that subscription plan.',
  ERR_DISPATCH_KYC_INCOMPLETE: 'Complete your courier box and dispatch permit verification before switching to Dispatch Rider mode.',
  ERR_DISPATCH_KYC_DOCUMENTS_REQUIRED: 'Upload the courier box photo and state dispatch permit to continue.',
  ERR_RIDER_MODE_NOT_APPROVED: 'That rider mode is not approved on your account yet.',
  ERR_ACTIVE_ORDER_MODE_LOCK: 'Finish your active ride or delivery before switching modes.',
  ERR_INVALID_MODE: 'Choose a valid rider mode and try again.',
  ERR_KYC_REQUIRED: 'Complete verification to use this feature.',
  ERR_KYC_REVIEW_PENDING: 'Your verification is still under review. We’ll notify you when it is approved.',
  ERR_GPS_OPT_IN_REQUIRED: 'Turn on location sharing in Settings before broadcasting GPS.',

  // Amebo and VTU
  ERR_AMEBO_INSUFFICIENT_TOKENS: 'You’re out of Amebo tokens for now. Check the token packs to keep chatting.',
  ERR_AMEBO_PROVIDER_UNAVAILABLE: 'Amebo is temporarily unavailable. Refresh your balance before trying again.',
  ERR_AMEBO_PROVIDER_FAILED: 'Amebo couldn’t finish that reply. Refresh your balance before trying again.',
  ERR_AMEBO_PROVIDER_TIMEOUT: 'Amebo took too long to reply. Your tokens were returned; please try again.',
  ERR_AMEBO_WALLET_UNAVAILABLE: 'Amebo could not load your token balance. Refresh the page and try again.',
  ERR_AMEBO_WALLET_NOT_FOUND: 'Your Amebo balance is not ready yet. Refresh the page and try again.',
  ERR_AMEBO_PACK_INVALID: 'That token pack is no longer available. Refresh the page to see current packs.',
  ERR_AMEBO_PURCHASE_FAILED: 'We could not confirm the token purchase. Check your transactions before trying again.',
  ERR_AMEBO_REQUEST_FAILED: 'Amebo could not process that request. Please try again.',
  ERR_AMEBO_TOKEN_CREDIT_FAILED: 'Your token purchase could not be completed. Check your transactions before trying again.',
  ERR_AMEBO_REQUEST_INVALID: 'Choose a supported language and try again.',
  ERR_AMEBO_AUDIO_INVALID: 'We couldn’t read that recording. Record a new message and try again.',
  ERR_AMEBO_AUDIO_TOO_LARGE: 'That recording is too large. Keep it under 5 MB and try again.',
  ERR_AMEBO_AUDIO_TYPE_INVALID: 'That audio format is not supported. Record in your browser and try again.',
  ERR_AMEBO_TOKEN_DEBIT_FAILED: 'Amebo could not reserve tokens. Refresh your balance and try again.',
  ERR_AMEBO_TOKEN_RESTORE_FAILED: 'Amebo could not confirm your token balance. Refresh your balance before trying again.',
  ERR_VTU_VENDOR_REJECTED: 'The data network rejected that purchase. Your wallet was refunded.',
  ERR_VTU_UNAVAILABLE: 'Data purchases are temporarily unavailable. Please try again shortly.',

  // Uploads and media
  ERR_MEDIA_UPLOAD_FAILED: 'That file could not be uploaded. Check the file type and try again.',
  ERR_MEDIA_NOT_FOUND: 'We couldn’t open that attachment.',
  ERR_INVALID_MEDIA_TYPE: 'Use a JPG, PNG, WEBP or PDF file under 5MB.',
};

/** Map backend error codes to plain-language, user-safe copy. */
export function friendlyError(codeOrMessage: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (typeof codeOrMessage !== 'string' || !codeOrMessage.trim()) return fallback;
  const code = codeOrMessage.trim();
  if (messages[code]) return messages[code];
  if (code.startsWith('ERR_')) {
    if (code.includes('AUTH_REQUIRED') || code.includes('TOKEN') || code.includes('SESSION')) return 'Your sign-in needs attention. Sign in again and retry.';
    if (code.includes('FORBIDDEN') || code.includes('ACCESS_DENIED') || code.includes('ROLE_') || code.includes('KYC_REQUIRED') || code.includes('APPROVED_')) return 'Your account can’t use this action yet. Check your role and verification status, or contact support.';
    if (code.includes('INSUFFICIENT') || code.includes('BALANCE')) return 'There isn’t enough balance for this action. Add funds or choose another option.';
    if (code.includes('NOT_FOUND') || code.includes('NOT_GRANTED')) return 'We couldn’t find the requested item. Refresh the page and try again.';
    if (code.includes('EXPIRED') || code.includes('WINDOW_CLOSED')) return 'This request has expired. Refresh the page to see the available next steps.';
    if (code.includes('INVALID') || code.includes('REQUIRED') || code.includes('MISSING')) return 'Please check the details and try again.';
    if (code.includes('UNAVAILABLE') || code.includes('UNCONFIGURED') || code.includes('NOT_CONFIGURED')) return 'This service is temporarily unavailable. Please try again shortly.';
    if (code.includes('FAILED') || code.includes('ERROR')) return 'We couldn’t complete that request. Please try again, and contact support if it keeps happening.';
    return 'We couldn’t complete that request. Please try again, and contact support if it keeps happening.';
  }
  return code;
}
