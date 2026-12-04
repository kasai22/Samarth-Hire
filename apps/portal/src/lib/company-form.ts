// Company profile form ↔ save_company_profile payload (pure, unit-tested).
import type { CompanyProfileInput } from '@samarth/shared';
import { formText } from './forms';

export const COMPANY_FIELDS = [
  'name',
  'legalName',
  'sectorId',
  'description',
  'website',
  'addressLine',
  'localityId',
  'pincode',
  'contactPerson',
  'contactEmail',
  'contactPhone',
  'registrationType',
  'registrationNumber',
  'gstin',
] as const;

/** Raw text values for `companyProfileSchema` (empty optional fields become null in the schema). */
export function readCompanyForm(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of COMPANY_FIELDS) out[f] = formText(form, f, f === 'description' ? 2000 : 300);
  return out;
}

/** snake_case payload for the database RPC (the database validates everything again). */
export function companyFormToPayload(v: CompanyProfileInput): Record<string, unknown> {
  return {
    name: v.name,
    legal_name: v.legalName ?? null,
    sector_id: v.sectorId,
    description: v.description ?? null,
    website: v.website ?? null,
    address_line: v.addressLine,
    locality_id: v.localityId,
    pincode: v.pincode,
    contact_person: v.contactPerson,
    contact_email: v.contactEmail,
    contact_phone: v.contactPhone,
    registration_type: v.registrationType ?? null,
    registration_number: v.registrationNumber ?? null,
    gstin: v.gstin ?? null,
  };
}
