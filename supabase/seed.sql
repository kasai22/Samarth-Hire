-- Samarth DEVELOPMENT seed: reference data only. No personal data of any kind.
--  * Locality names/PIN codes are public place names for development; Operations must confirm
--    the launch list before production (D-36).
--  * Telugu labels (label_te / name_te) are intentionally NULL: they must come from a native
--    reviewer (D-43). Apps fall back to English.
--  * Prices are the PRD's proposed pilot hypotheses, exclusive of 18% GST (D-07), configurable by admin.

-- ---------------- geography ----------------
insert into public.cities (slug, name_en, state, district, is_active, is_launch_city)
values ('visakhapatnam', 'Visakhapatnam', 'Andhra Pradesh', 'Visakhapatnam', true, true)
on conflict (slug) do update set district = excluded.district;

insert into public.localities (city_id, name_en, pincode, sort_order)
select c.id, l.name, l.pin, l.ord
from public.cities c,
  (values
    ('Akkayyapalem', '530016', 10), ('Allipuram', '530004', 20), ('Asilmetta', '530003', 30),
    ('Autonagar', '530012', 40), ('Bheemunipatnam', '531163', 50), ('Duvvada', '530046', 60),
    ('Dwaraka Nagar', '530016', 70), ('Gajuwaka', '530026', 80), ('Gopalapatnam', '530027', 90),
    ('Jagadamba Junction', '530002', 100), ('Kancharapalem', '530008', 110), ('Kommadi', '530048', 120),
    ('Lawsons Bay Colony', '530017', 130), ('Maddilapalem', '530013', 140), ('Madhurawada', '530048', 150),
    ('Malkapuram', '530011', 160), ('Marripalem', '530009', 170), ('MVP Colony', '530017', 180),
    ('NAD Junction', '530009', 190), ('Old Town', '530001', 200), ('Pendurthi', '531173', 210),
    ('PM Palem', '530041', 220), ('Rushikonda', '530045', 230), ('Seethammadhara', '530013', 240),
    ('Simhachalam', '530028', 250), ('Siripuram', '530003', 260), ('Steel Plant (Ukkunagaram)', '530032', 270),
    ('Yendada', '530045', 280)
  ) as l(name, pin, ord)
where c.slug = 'visakhapatnam'
on conflict (city_id, name_en) do nothing;

-- ---------------- sectors and job categories (PID §4.2) ----------------
insert into public.sectors (slug, label_en, sort_order) values
  ('healthcare', 'Healthcare and care', 10),
  ('retail', 'Retail and stores', 20),
  ('hospitality', 'Food service and hospitality', 30),
  ('logistics', 'Logistics and warehousing', 40),
  ('manufacturing', 'Manufacturing and production', 50),
  ('facilities', 'Facilities and housekeeping', 60),
  ('security-transport', 'Security and transport', 70),
  ('sales-field', 'Sales and field operations', 80),
  ('other-entry-level', 'Other entry-level roles', 90)
on conflict (slug) do nothing;

insert into public.job_categories (sector_id, slug, label_en, sort_order)
select s.id, c.slug, c.label, c.ord
from public.sectors s
join (values
  ('healthcare', 'ward-assistant', 'Ward assistant', 10),
  ('healthcare', 'patient-care-attendant', 'Patient care attendant', 20),
  ('healthcare', 'nursing-assistant', 'Nursing assistant', 30),
  ('healthcare', 'general-duty-assistant', 'General duty assistant', 40),
  ('healthcare', 'hospital-housekeeping', 'Hospital housekeeping', 50),
  ('healthcare', 'clinic-helper', 'Clinic helper', 60),
  ('retail', 'store-helper', 'Store helper', 10),
  ('retail', 'sales-associate', 'Sales associate', 20),
  ('retail', 'cashier', 'Cashier', 30),
  ('retail', 'shelf-stocker', 'Shelf stocker', 40),
  ('retail', 'inventory-assistant', 'Inventory assistant', 50),
  ('hospitality', 'kitchen-helper', 'Kitchen helper', 10),
  ('hospitality', 'steward', 'Steward', 20),
  ('hospitality', 'waiter', 'Waiter', 30),
  ('hospitality', 'housekeeping-associate', 'Housekeeping associate', 40),
  ('logistics', 'picker-packer', 'Picker / packer', 10),
  ('logistics', 'warehouse-helper', 'Warehouse helper', 20),
  ('logistics', 'loader', 'Loader', 30),
  ('logistics', 'delivery-associate', 'Delivery associate', 40),
  ('logistics', 'dispatch-assistant', 'Dispatch assistant', 50),
  ('manufacturing', 'production-helper', 'Production helper', 10),
  ('manufacturing', 'machine-operator-trainee', 'Machine operator trainee', 20),
  ('manufacturing', 'assembly-worker', 'Assembly worker', 30),
  ('manufacturing', 'packing-associate', 'Packing associate', 40),
  ('facilities', 'housekeeping-staff', 'Housekeeping staff', 10),
  ('facilities', 'office-cleaner', 'Office cleaner', 20),
  ('facilities', 'maintenance-helper', 'Maintenance helper', 30),
  ('facilities', 'facility-assistant', 'Facility assistant', 40),
  ('security-transport', 'security-guard', 'Security guard', 10),
  ('security-transport', 'driver', 'Driver', 20),
  ('security-transport', 'fleet-helper', 'Fleet helper', 30),
  ('security-transport', 'parking-attendant', 'Parking attendant', 40),
  ('sales-field', 'field-sales-executive', 'Field sales executive', 10),
  ('sales-field', 'promoter', 'Promoter', 20),
  ('sales-field', 'collection-field-staff', 'Collection field staff', 30),
  ('sales-field', 'survey-field-associate', 'Survey / field associate', 40),
  ('other-entry-level', 'office-assistant', 'Office assistant', 10),
  ('other-entry-level', 'data-entry-operator', 'Data entry operator', 20),
  ('other-entry-level', 'office-attendant', 'Office attendant', 30),
  ('other-entry-level', 'back-office-support', 'Back-office support', 40)
) as c(sector, slug, label, ord) on c.sector = s.slug
on conflict (slug) do nothing;

-- ---------------- controlled vocabularies (PRD §7.1, §8.1) ----------------
insert into public.taxonomy_options (kind, code, label_en, sort_order, meta) values
  ('education', 'none', 'No formal schooling', 10, '{"rank":0}'),
  ('education', 'class_10', '10th', 20, '{"rank":1}'),
  ('education', 'class_12', 'Intermediate (12th)', 30, '{"rank":2}'),
  ('education', 'iti', 'ITI', 40, '{"rank":2}'),
  ('education', 'diploma', 'Diploma', 50, '{"rank":3}'),
  ('education', 'graduate', 'Graduate', 60, '{"rank":4}'),
  ('education', 'postgraduate', 'Postgraduate', 70, '{"rank":5}'),
  ('education', 'other', 'Other', 80, '{"rank":null}'),
  ('experience_band', 'fresher', 'Fresher', 10, '{"min_years":0}'),
  ('experience_band', 'lt_1_year', 'Less than 1 year', 20, '{"min_years":0}'),
  ('experience_band', 'y1_3', '1–3 years', 30, '{"min_years":1}'),
  ('experience_band', 'y3_plus', '3+ years', 40, '{"min_years":3}'),
  ('availability', 'immediately', 'Available immediately', 10, '{"days":0}'),
  ('availability', 'within_7_days', 'Within 7 days', 20, '{"days":7}'),
  ('availability', 'within_15_days', 'Within 15 days', 30, '{"days":15}'),
  ('availability', 'within_30_days', 'Within 30 days', 40, '{"days":30}'),
  ('availability', 'other_date', 'Other date', 50, '{}'),
  ('shift', 'day', 'Day shift', 10, '{}'),
  ('shift', 'night', 'Night shift', 20, '{}'),
  ('shift', 'rotational', 'Rotational shift', 30, '{}'),
  ('shift', 'flexible', 'Flexible / any', 40, '{}'),
  ('employment_type', 'full_time', 'Full-time', 10, '{}'),
  ('employment_type', 'part_time', 'Part-time', 20, '{}'),
  ('employment_type', 'temporary', 'Temporary', 30, '{}'),
  ('employment_type', 'contract', 'Contract', 40, '{}'),
  ('employment_type', 'apprenticeship', 'Apprenticeship', 50, '{}'),
  ('employment_type', 'other', 'Other', 60, '{}'),
  ('benefit', 'meals', 'Meals', 10, '{}'),
  ('benefit', 'transport', 'Transport', 20, '{}'),
  ('benefit', 'accommodation', 'Accommodation', 30, '{}'),
  ('benefit', 'insurance', 'Insurance', 40, '{}'),
  ('benefit', 'pf_esi', 'PF / ESI', 50, '{}'),
  ('benefit', 'weekly_off', 'Weekly off', 60, '{}'),
  ('benefit', 'incentives', 'Incentives', 70, '{}'),
  ('benefit', 'uniform', 'Uniform provided', 80, '{}'),
  ('skill', 'cash_handling', 'Cash handling', 10, '{}'),
  ('skill', 'customer_service', 'Customer service', 20, '{}'),
  ('skill', 'cooking', 'Cooking', 30, '{}'),
  ('skill', 'cleaning', 'Cleaning', 40, '{}'),
  ('skill', 'housekeeping', 'Housekeeping', 50, '{}'),
  ('skill', 'patient_care', 'Patient care', 60, '{}'),
  ('skill', 'first_aid', 'First aid', 70, '{}'),
  ('skill', 'packing', 'Packing', 80, '{}'),
  ('skill', 'loading_unloading', 'Loading and unloading', 90, '{}'),
  ('skill', 'inventory', 'Stock and inventory', 100, '{}'),
  ('skill', 'forklift', 'Forklift operation', 110, '{}'),
  ('skill', 'two_wheeler_driving', 'Two-wheeler driving', 120, '{}'),
  ('skill', 'lmv_driving', 'Car / LMV driving', 130, '{}'),
  ('skill', 'computer_basics', 'Basic computer use', 140, '{}'),
  ('skill', 'data_entry', 'Data entry', 150, '{}'),
  ('skill', 'sales', 'Sales', 160, '{}'),
  ('skill', 'security_guarding', 'Security guarding', 170, '{}'),
  ('skill', 'machine_operation', 'Machine operation', 180, '{}'),
  ('skill', 'electrical', 'Electrical work', 190, '{}'),
  ('skill', 'plumbing', 'Plumbing', 200, '{}'),
  ('skill', 'tailoring', 'Tailoring', 210, '{}'),
  ('skill', 'spoken_english', 'Spoken English', 220, '{}'),
  ('skill', 'spoken_hindi', 'Spoken Hindi', 230, '{}'),
  ('report_reason', 'suspicious', 'Looks suspicious or like a scam', 10, '{}'),
  ('report_reason', 'asks_for_money', 'Asks candidates for money', 20, '{}'),
  ('report_reason', 'misleading', 'Misleading pay or details', 30, '{}'),
  ('report_reason', 'duplicate', 'Duplicate listing', 40, '{}'),
  ('report_reason', 'discriminatory', 'Discriminatory', 50, '{}'),
  ('report_reason', 'inappropriate', 'Inappropriate content', 60, '{}'),
  ('report_reason', 'other', 'Something else', 70, '{}'),
  ('job_close_reason', 'filled', 'Position filled', 10, '{}'),
  ('job_close_reason', 'no_longer_needed', 'No longer hiring', 20, '{}'),
  ('job_close_reason', 'other', 'Other', 30, '{}'),
  ('moderation_reason', 'reported_under_review', 'Under review after a report', 10, '{}'),
  ('moderation_reason', 'scam_suspected', 'Suspected scam', 20, '{}'),
  ('moderation_reason', 'asks_for_money', 'Asks candidates for money', 30, '{}'),
  ('moderation_reason', 'misleading_pay', 'Misleading pay', 40, '{}'),
  ('moderation_reason', 'discriminatory', 'Discriminatory content', 50, '{}'),
  ('moderation_reason', 'duplicate', 'Duplicate', 60, '{}'),
  ('moderation_reason', 'policy_violation', 'Other policy violation', 70, '{}'),
  -- Education stream / trade ("education category" in the employee brief).
  ('education_stream', 'general', 'General / no stream', 10, '{}'),
  ('education_stream', 'science', 'Science (MPC / BiPC)', 20, '{}'),
  ('education_stream', 'commerce', 'Commerce (CEC / MEC)', 30, '{}'),
  ('education_stream', 'arts', 'Arts / Humanities', 40, '{}'),
  ('education_stream', 'iti_trade', 'ITI trade (electrician, fitter…)', 50, '{}'),
  ('education_stream', 'engineering', 'Engineering / Polytechnic', 60, '{}'),
  ('education_stream', 'health_nursing', 'Health / Nursing / Pharmacy', 70, '{}'),
  ('education_stream', 'computers', 'Computers / IT', 80, '{}'),
  ('education_stream', 'hotel_management', 'Hotel management / Catering', 90, '{}'),
  ('education_stream', 'other', 'Other', 100, '{}')
on conflict (kind, code) do nothing;

-- ---------------- posting packages (PRD §10.4) ----------------
insert into public.packages
  (code, kind, name_en, description_en, price_paise, tax_mode, tax_rate_bps, validity_days, featured_days,
   credits, credit_validity_days, is_active, is_purchasable, sort_order)
values
  ('standard_post', 'single_post', 'Standard job post', 'One job listing, live for 30 days.',
   39900, 'exclusive', 1800, 30, null, null, null, true, true, 10),
  ('featured_7d', 'featured_addon', 'Featured add-on', 'Shown at the top of matching searches for 7 days. Does not guarantee applications.',
   19900, 'exclusive', 1800, null, 7, null, null, true, true, 20),
  ('bundle_5', 'bundle', '5-post bundle', 'Five standard posts. Each post is live for 30 days.',
   149900, 'exclusive', 1800, 30, null, 5, 180, true, true, 30),
  -- Coming Soon only. The schema forbids ever making this purchasable in the MVP.
  ('candidate_database', 'candidate_database', 'Candidate database', 'Coming soon.',
   0, 'exclusive', 1800, null, null, null, null, false, false, 99)
on conflict (code) do nothing;

-- ---------------- settings ----------------
insert into public.app_settings (key, value, is_public, description) values
  ('launch.city_slug', '"visakhapatnam"', true, 'Active launch city'),
  ('cv.max_bytes', '5242880', true, 'Maximum CV size in bytes'),
  ('cv.allowed_extensions', '["pdf","doc","docx"]', true, 'Allowed CV file extensions'),
  ('otp.resend_cooldown_seconds', '30', true, 'Seconds before an OTP can be resent'),
  ('application.correction_window_days', '7', false, 'Days an employer can correct a status'),
  ('order.expiry_minutes', '30', false, 'Unpaid orders expire after this many minutes (D-52)'),
  ('tax.default_rate_bps', '1800', false, 'Default GST rate in basis points (D-07)'),
  ('support.contact', '{"email":null,"phone":null,"hours":null,"status":"DRAFT - set by Operations"}', true, 'Support contact shown in apps'),
  ('policy.urls', '{"privacy":null,"terms":null,"employer_terms":null,"refunds":null,"status":"DRAFT - pending legal review"}', true, 'Policy document links (D-44)')
on conflict (key) do nothing;

-- Local development and automated tests only: the fake payment provider (D-106). Migrations keep it
-- off everywhere else, and the portal refuses to start with PAYMENT_PROVIDER=fake in production.
update public.app_settings set value = 'true' where key = 'payments.fake_allowed';
