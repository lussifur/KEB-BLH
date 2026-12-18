-- =====================================================================
-- KEB AOA portal -- reference data (lookup values + default fee schedule)
--
-- Run AFTER schema.sql:   psql "$DATABASE_URL" -f database/reference-data.sql
-- Idempotent: ON CONFLICT DO NOTHING never overwrites a row an admin has
-- since edited (e.g. a fee amount changed in the admin screen).
--
-- This file holds NO member data. Members come from the importer.
-- =====================================================================

BEGIN;

-- Companies. The importer maps every spelling in the legacy list onto these codes.
INSERT INTO companies (code, name, sort_order) VALUES
  ('KPTCL',  'Karnataka Power Transmission Corporation Limited',        1),
  ('BESCOM', 'Bangalore Electricity Supply Company Limited',            2),
  ('MESCOM', 'Mangalore Electricity Supply Company Limited',            3),
  ('HESCOM', 'Hubli Electricity Supply Company Limited',                4),
  ('GESCOM', 'Gulbarga Electricity Supply Company Limited',             5),
  ('CESC',   'Chamundeshwari Electricity Supply Corporation Limited',   6),
  ('PCKL',   'Power Company of Karnataka Limited',                      7),
  ('KSPDCL', 'Karnataka Solar Power Development Corporation Limited',   8),
  ('KREDL',  'Karnataka Renewable Energy Development Limited',          9),
  ('KERC',   'Karnataka Electricity Regulatory Commission',            10),
  ('SLDC',   'State Load Despatch Centre',                             11),
  ('GOK',    'Government of Karnataka',                                12),
  ('OTHER',  'Other organisation',                                     99)
ON CONFLICT (code) DO NOTHING;

-- Fee schedule from the membership application form. Amounts are paise (Rs 50 = 5000).
-- Benevolent Fund and Welfare Fund Advance are "marked" on the paper form and are NOT
-- in its handwritten total of Rs 6,650 (= 50 + 1,000 + 600 + 5,000), so they start as
-- optional. Admins can change any amount or the mandatory flag in the admin screen.
INSERT INTO fee_components (code, label, amount_paise, is_mandatory, sort_order, note) VALUES
  ('admission_fee',         'Admission Fee',         5000,   TRUE,  1, ''),
  ('life_membership_fee',   'Life Membership Fee',   100000, TRUE,  2, ''),
  ('benevolent_fund',       'Benevolent Fund',       50000,  FALSE, 3, 'Marked on the form; not in its printed total'),
  ('annual_subscription',   'Annual Subscription',   60000,  TRUE,  4, ''),
  ('building_fund',         'Building Fund',         500000, TRUE,  5, ''),
  ('welfare_fund_advance',  'Welfare Fund Advance',  40000,  FALSE, 6, 'Marked on the form; not in its printed total')
ON CONFLICT (code) DO NOTHING;

COMMIT;
