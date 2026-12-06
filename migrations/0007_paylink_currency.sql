-- BOSS ruling 6 Dec 2026: a pay link keeps the currency the host chose (INR or USD); NULL = the tenant's base currency.
ALTER TABLE game_pay_link ADD COLUMN currency TEXT;
