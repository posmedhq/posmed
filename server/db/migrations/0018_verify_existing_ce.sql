-- Email verification now holds posts when the workspace owner hasn't verified, but only when email is set up.
-- Accounts made before this, through setup or an invite, were never asked to verify, so they're marked verified now
-- instead of suddenly having their posts held. Cloud accounts (plan free and up) are left alone.
UPDATE `users` SET `email_verified_at` = `created_at` WHERE `email_verified_at` IS NULL AND `plan` = 'ce';
