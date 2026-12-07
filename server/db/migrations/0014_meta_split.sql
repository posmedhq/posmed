-- App Meta dipisah jadi Facebook dan Instagram. Baris lama milik Facebook Page.
UPDATE `platform_credentials` SET `platform` = 'facebook' WHERE `platform` = 'meta';
