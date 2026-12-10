import { requireUser, type AuthenticatedUser, type RequireUserResult } from './require-user';
import { DEPARTMENT_ACCESS, type DepartmentKey } from './department-map';

export { DEPARTMENT_ACCESS };
export type { DepartmentKey };

const normalize = (code: string) => code.trim().toUpperCase();

/** Maps any stored department code or alias (e.g. "QC_WASHING") to its department key. */
export function departmentKeyFor(code: string | null | undefined): DepartmentKey | null {
  if (!code) return null;
  const wanted = normalize(code);
  for (const key of Object.keys(DEPARTMENT_ACCESS) as DepartmentKey[]) {
    if ((DEPARTMENT_ACCESS[key].codes as readonly string[]).includes(wanted)) return key;
  }
  return null;
}

/** True when the user is an administrator or belongs to the department that `code` names. */
export function userBelongsToDepartment(user: AuthenticatedUser, code: string | null | undefined): boolean {
  if (user.isAdmin) return true;
  const key = departmentKeyFor(code);
  if (!key) return false;
  const access = DEPARTMENT_ACCESS[key];
  const codes = access.codes as readonly string[];
  const roles = access.roles as readonly string[];
  return (
    codes.includes(normalize(user.departmentCode || '')) ||
    codes.includes(normalize(user.sessionDepartment)) ||
    user.roles.some((role) => roles.includes(role))
  );
}

/**
 * Route-handler guard for department endpoints. Passes for administrators and for members
 * of any of the listed departments. Usage:
 *   const { user: authUser, response: authResponse } = await requireDepartment(request, 'STITCHING');
 *   if (!authUser) return authResponse;
 */
export function requireDepartment(request: Request, ...keys: DepartmentKey[]): Promise<RequireUserResult> {
  return requireUser(request, {
    departments: keys.flatMap((key) => DEPARTMENT_ACCESS[key].codes),
    roles: keys.flatMap((key) => DEPARTMENT_ACCESS[key].roles),
  });
}

/**
 * Who may change a challan through the generic challan routes: receiving belongs to the
 * destination department; any other update may come from either the sender or the receiver.
 */
export function canUpdateChallan(
  user: AuthenticatedUser,
  challan: { fromDepartment: string; toDepartment: string },
  status?: string | null,
): boolean {
  if (status === 'RECEIVED') return userBelongsToDepartment(user, challan.toDepartment);
  return userBelongsToDepartment(user, challan.toDepartment) || userBelongsToDepartment(user, challan.fromDepartment);
}
