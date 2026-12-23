-- Shared products that are tobacco or nicotine (cigarettes, vapes and e-liquid, heated
-- tobacco, nicotine pouches) leave the shared catalogue: Google Play doesn't allow an app
-- to help sell them (https://support.google.com/googleplay/android-developer/answer/9878810),
-- and the daily import already leaves out tobacco and vape aisles (scripts/import/aisles.ts).
--
-- On Dec 23, 2026 this matched 159 products, all from the one-time Panda Mart import: no
-- store listing, no other store and no one's list used them. Nothing is deleted: a retired
-- product keeps its row and prices, and the app hides it. Private products aren't touched.
-- To bring one back, set its status to 'active'.

UPDATE spendless.catalog_products SET status = 'retired', match_key = ''
WHERE owner_id IS NULL AND status = 'active' AND (
  category = 'Nicotine Hub'
  OR name ~* '^(relx|velo|zyn|iqos|ivg|drip ?down|lucky strike|swift pre filled pod|skipper (intense|powerplay)|al fakher crown bar|infinity (8k|bar|disposable|tornado|ultra|brain freeze)|fusion .* puffs)\M'
);
