-- DEV ONLY (D-69): fictional companies and jobs so the employee app has something to browse before
-- employer posting is built. NEVER load this into production. It is part of the local `db reset`
-- seeds (config.jsonc) and is applied to the hosted dev project by hand.
--
-- Every company name starts with "[Sample]" and every description says it is not a real job.
-- One sample employer account per company (one company per account, D-17); none has a password,
-- so none can sign in.
-- Safe to run again: rows have fixed ids, and a re-run refreshes listing dates so jobs stay live.
-- Requires seed.sql (sectors, categories, localities, taxonomy).

begin;

-- ---------------- sample employers (cannot sign in) ----------------
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
select ('5a3d1e00-0000-4000-8000-0000000000e' || n)::uuid, 'authenticated', 'authenticated',
  'sample-employer-' || n || '@samarth.invalid', now(), '{"sample": true}', '{"sample": true}'
from generate_series(1, 8) n
on conflict (id) do nothing;

-- ---------------- companies ----------------
insert into public.companies (id, name, sector_id, contact_person, contact_email, contact_phone,
  address_line, locality_id, pincode, verification_state, created_by)
select c.id::uuid, c.name, s.id, 'Sample Contact', 'sample-employer-' || right(c.id, 1) || '@samarth.invalid',
  '+919999900090', 'Sample address (not real)', l.id, l.pincode, c.verified::public.verification_state,
  ('5a3d1e00-0000-4000-8000-0000000000e' || right(c.id, 1))::uuid
from (values
  ('5a3d1e00-0000-4000-8000-0000000000c1', '[Sample] Coastal Fresh Mart',   'retail',             'Dwaraka Nagar', 'verified'),
  ('5a3d1e00-0000-4000-8000-0000000000c2', '[Sample] Harbour Logistics',    'logistics',          'Gajuwaka',      'verified'),
  ('5a3d1e00-0000-4000-8000-0000000000c3', '[Sample] Seaview Care Hospital','healthcare',         'MVP Colony',    'unverified'),
  ('5a3d1e00-0000-4000-8000-0000000000c4', '[Sample] Beach Road Kitchen',   'hospitality',        'Siripuram',     'unverified'),
  ('5a3d1e00-0000-4000-8000-0000000000c5', '[Sample] Steel City Packaging', 'manufacturing',      'Autonagar',     'verified'),
  ('5a3d1e00-0000-4000-8000-0000000000c6', '[Sample] Vizag Facility Care',  'facilities',         'Madhurawada',   'unverified'),
  ('5a3d1e00-0000-4000-8000-0000000000c7', '[Sample] Guardwell Security',   'security-transport', 'NAD Junction',  'unverified'),
  ('5a3d1e00-0000-4000-8000-0000000000c8', '[Sample] Bright Office Services','other-entry-level', 'Seethammadhara','unverified')
) as c(id, name, sector, locality, verified)
join public.sectors s on s.slug = c.sector
join public.localities l on l.name_en = c.locality
on conflict (id) do nothing;

-- ---------------- jobs ----------------
-- (id suffix, company, category slug, locality, title, pay min, pay max, period, type, experience,
--  education min, shifts, skills, benefits, vacancies, days since posted, featured)
create temporary table sample_jobs on commit drop as
select * from (values
  ('01','c1','store-helper',          'Dwaraka Nagar', 'Store helper',                 11000, 13000, 'month','full_time','fresher',  'class_10', '{day}',            '{customer_service}',          '{weekly_off,uniform}',      3, 0, true),
  ('02','c1','cashier',               'Dwaraka Nagar', 'Cashier',                      13000, 16000, 'month','full_time','lt_1_year','class_12', '{day}',            '{cash_handling,computer_basics}','{weekly_off,incentives}', 2, 1, false),
  ('03','c1','shelf-stocker',         'MVP Colony',    'Shelf stocker (evening)',        380,   450, 'day',  'part_time','fresher',  'none',     '{flexible}',       '{inventory}',                 '{}',                        4, 2, false),
  ('04','c1','sales-associate',       'Jagadamba Junction','Sales associate',          12000, 15000, 'month','full_time','fresher',  'class_10', '{day}',            '{sales,customer_service}',    '{incentives,weekly_off}',   5, 3, false),
  ('05','c2','picker-packer',         'Gajuwaka',      'Picker and packer',            12000, 14000, 'month','full_time','fresher',  'none',     '{day,night}',      '{packing}',                   '{transport,meals}',        10, 0, true),
  ('06','c2','loader',                'Gajuwaka',      'Loader (night shift)',           550,   650, 'day',  'temporary','fresher',  'none',     '{night}',          '{loading_unloading}',         '{meals}',                   8, 1, false),
  ('07','c2','delivery-associate',    'Madhurawada',   'Delivery associate (two-wheeler)',15000,20000,'month','full_time','lt_1_year','class_10', '{day}',            '{two_wheeler_driving}',       '{incentives,insurance}',    6, 2, false),
  ('08','c2','warehouse-helper',      'Duvvada',       'Warehouse helper',             12500, 14500, 'month','contract', 'fresher',  'class_10', '{rotational}',     '{inventory,forklift}',        '{pf_esi,transport}',        5, 5, false),
  ('09','c3','ward-assistant',        'MVP Colony',    'Ward assistant',               11000, 13500, 'month','full_time','fresher',  'class_10', '{rotational}',     '{patient_care}',              '{pf_esi,uniform}',          4, 1, false),
  ('10','c3','patient-care-attendant','MVP Colony',    'Patient care attendant',       13000, 16000, 'month','full_time','y1_3',     'class_12', '{rotational}',     '{patient_care,first_aid}',    '{pf_esi,meals}',            3, 4, false),
  ('11','c3','hospital-housekeeping', 'Siripuram',     'Hospital housekeeping staff',  10500, 12000, 'month','full_time','fresher',  'none',     '{day,night}',      '{cleaning,housekeeping}',     '{uniform,weekly_off}',      6, 6, false),
  ('12','c4','kitchen-helper',        'Siripuram',     'Kitchen helper',               10000, 12000, 'month','full_time','fresher',  'none',     '{day}',            '{cooking,cleaning}',          '{meals,accommodation}',     2, 0, false),
  ('13','c4','waiter',                'Rushikonda',    'Waiter / steward',             11000, 14000, 'month','full_time','lt_1_year','class_10', '{rotational}',     '{customer_service,spoken_english}','{meals,incentives}',   3, 2, true),
  ('14','c4','steward',               'Lawsons Bay Colony','Weekend steward',            600,   700, 'day',  'part_time','fresher',  'none',     '{flexible}',       '{customer_service}',          '{meals}',                   4, 3, false),
  ('15','c5','production-helper',     'Autonagar',     'Production helper',            12000, 15000, 'month','full_time','fresher',  'class_10', '{rotational}',     '{machine_operation}',         '{pf_esi,transport,meals}', 12, 1, false),
  ('16','c5','packing-associate',     'Autonagar',     'Packing associate',            11500, 13000, 'month','full_time','fresher',  'none',     '{day}',            '{packing}',                   '{pf_esi,uniform}',          8, 4, false),
  ('17','c5','machine-operator-trainee','Steel Plant (Ukkunagaram)','Machine operator trainee',9000,11000,'month','apprenticeship','fresher','iti','{day}',            '{machine_operation,electrical}','{transport}',             3, 7, false),
  ('18','c6','housekeeping-staff',    'Madhurawada',   'Housekeeping staff (IT park)', 11000, 12500, 'month','full_time','fresher',  'none',     '{day}',            '{cleaning,housekeeping}',     '{uniform,pf_esi}',          6, 2, false),
  ('19','c6','maintenance-helper',    'Yendada',       'Maintenance helper',           13000, 16000, 'month','full_time','y1_3',     'iti',      '{day}',            '{electrical,plumbing}',       '{pf_esi}',                  2, 8, false),
  ('20','c7','security-guard',        'NAD Junction',  'Security guard',               12000, 14000, 'month','full_time','fresher',  'class_10', '{day,night}',      '{security_guarding}',         '{uniform,pf_esi}',          7, 1, false),
  ('21','c7','driver',                'Gopalapatnam',  'Driver (LMV)',                 16000, 19000, 'month','full_time','y3_plus',  'class_10', '{day}',            '{lmv_driving}',               '{meals}',                   1, 5, false),
  ('22','c8','data-entry-operator',   'Seethammadhara','Data entry operator',          12000, 15000, 'month','full_time','fresher',  'class_12', '{day}',            '{data_entry,computer_basics}','{weekly_off}',              2, 0, false),
  ('23','c8','office-assistant',      'Old Town',      'Office assistant',             10000, 12000, 'month','full_time','fresher',  'class_10', '{day}',            '{computer_basics,spoken_english}','{weekly_off}',          1, 3, false),
  ('24','c8','back-office-support',   'PM Palem',      'Back office support (pay on interview)', null, null, null,'full_time','lt_1_year','graduate','{day}',            '{computer_basics}',           '{}',                        2, 6, false)
) as j(n, company, category, locality, title, pay_min, pay_max, period, emp_type, experience, education, shifts, skills, benefits, vacancies, age_days, featured);

insert into public.jobs (id, company_id, title, sector_id, category_id, description, vacancies,
  employment_type_code, salary_disclosed, salary_not_disclosed_ack, salary_min, salary_max, salary_period,
  locality_id, address_text, education_min_code, experience_code, shift_codes, shift_timing, working_hours,
  benefit_codes, skill_codes, no_candidate_fees_confirmed, created_by)
select ('5a3d1e00-0000-4000-8000-0000000001' || j.n)::uuid,
  ('5a3d1e00-0000-4000-8000-0000000000' || j.company)::uuid,
  j.title, jc.sector_id, jc.id,
  'Sample listing for app development. This is not a real job and no one will contact you about it.' || E'\n\n' ||
  'You will help the team with day-to-day work as a ' || lower(j.title) || '. Training is given on the first days.',
  j.vacancies, j.emp_type, j.pay_min is not null, j.pay_min is null, j.pay_min, j.pay_max,
  j.period::public.salary_period, l.id, 'Near ' || l.name_en || ' (sample address)', j.education, j.experience,
  j.shifts::text[],
  case when 'night' = any (j.shifts::text[]) then '9 PM – 6 AM' when 'rotational' = any (j.shifts::text[]) then 'Rotating weekly' else '9 AM – 6 PM' end,
  case when j.emp_type = 'part_time' then '4–5 hours a day' else '8 hours a day, 6 days a week' end,
  j.benefits::text[], j.skills::text[], true, ('5a3d1e00-0000-4000-8000-0000000000e' || right(j.company, 1))::uuid
from sample_jobs j
join public.job_categories jc on jc.slug = j.category
join public.localities l on l.name_en = j.locality
on conflict (id) do nothing;

-- Publish new rows (draft → active by the system, the same path payment fulfilment will use)…
update public.jobs set status = 'active', published_at = now() - make_interval(days => s.age_days),
  expires_at = now() + interval '30 days'
from sample_jobs s
where jobs.id = ('5a3d1e00-0000-4000-8000-0000000001' || s.n)::uuid and jobs.status = 'draft';

-- …and keep re-seeded rows fresh.
update public.jobs set published_at = now() - make_interval(days => s.age_days),
  expires_at = now() + interval '30 days',
  featured_until = case when s.featured then now() + interval '14 days' end
from sample_jobs s
where jobs.id = ('5a3d1e00-0000-4000-8000-0000000001' || s.n)::uuid and jobs.status = 'active';

commit;
