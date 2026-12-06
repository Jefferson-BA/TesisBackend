export const REQUIRED_PROFILE_FIELDS = [
  'name',
  'email',
  'phone',
  'address',
] as const;
export type ProfileField = (typeof REQUIRED_PROFILE_FIELDS)[number];

/** Required nonblank account fields; legal consent is an independent concern. */
export function profileStatus(
  user: Partial<Record<ProfileField, string | null>>,
) {
  const missingProfileFields = REQUIRED_PROFILE_FIELDS.filter(
    (field) => !user[field]?.trim(),
  );
  return {
    profileComplete: missingProfileFields.length === 0,
    missingProfileFields,
  };
}
