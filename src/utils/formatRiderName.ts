
export interface RiderNameFields {
  firstName: string;
  middleName?: string;
  lastName: string;
  suffix: string;
}

export function formatRiderName(
  name: RiderNameFields
): string {
  return [
    name.firstName,
    name.middleName,
    name.lastName,
    name.suffix,
  ]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' ');
}
