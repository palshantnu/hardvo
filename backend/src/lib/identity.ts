/**
 * User Type Check (module 3) and Delivery Login (delivery module 1).
 *  - Partner  = active Employees row whose Phone matches and whose department type is an app role (any type except
 *               the internal ones: Employee / delivery) — e.g. Partner, AoA/RWA or Contractor, and any new CRM type.
 *  - Delivery = active Employees row whose Phone matches and whose department type / name / designation contains "deliver".
 * Employees.DepartmentType / DepartmentName are int ids (FKs to EmployeesDepartmentType / EmployeesDepartmentName):
 * always read them through EMPLOYEE_DEPT_SQL, which turns them into names.
 *  - Customer = Customer row whose Mobile matches (created on first login).
 * Partners also get a Customer row so Cart / Orders / CustomerAddress (keyed by CustomerId) work unchanged.
 */
import type { Db } from '../db/pool';
import { APP_ACTOR, DELIVERY_DEPARTMENT_MATCH, INTERNAL_DEPARTMENT_TYPES, PARTNER_DEPARTMENT_TYPE, PARTNER_NAME_FIXES, type PartnerType } from '../config/constants';
import { forbidden } from './errors';

/** Normalise a stored phone column to its last 10 digits. */
export const phone10Sql = (col: string) =>
  `RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(${col}, ' ', ''), '-', ''), '+', ''), '(', ''), ')', ''), 10)`;

const lc = (s: unknown) => (s === null || s === undefined ? '' : String(s)).trim().toLowerCase();

/**
 * FROM clause for Employees `e` with the department names joined in:
 * DeptTypeName ('Employee' | 'Partner' | 'AoA/RWA or Contractor'), DeptName ('Plumber', …).
 */
export const EMPLOYEE_DEPT_SQL = `Employees e
  LEFT JOIN EmployeesDepartmentType dt ON dt.DepartmentTypeId = e.DepartmentType
  LEFT JOIN EmployeesDepartmentName dn ON dn.DepartmentId = e.DepartmentName`;
export const EMPLOYEE_DEPT_COLS = `dt.DepartmentTypeName AS DeptTypeName, dn.DepartmentName AS DeptName`;

/** True for department types the app offers as roles (not staff / riders). */
export const isAppRoleType = (typeName: string | null | undefined) => {
  const t = lc(typeName);
  return !!t && !INTERNAL_DEPARTMENT_TYPES.includes(t) && !t.includes(DELIVERY_DEPARTMENT_MATCH);
};

export const isPartnerRow = (e: { DeptTypeName: string | null }) => isAppRoleType(e.DeptTypeName);

const slug = (s: unknown) => lc(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * Partner type shown in the app: the trade for type 'Partner' ('Plumber' → 'plumber', 'Maison' → 'mason', '' → 'other');
 * the type's own name for every other type ('AoA/RWA or Contractor' → 'aoa-rwa-or-contractor').
 */
export function partnerTypeOf(deptTypeName: string | null | undefined, deptName: string | null | undefined): PartnerType {
  if (lc(deptTypeName) !== PARTNER_DEPARTMENT_TYPE && deptTypeName) return slug(deptTypeName);
  const n = slug(deptName);
  return PARTNER_NAME_FIXES[n] ?? (n || 'other');
}

type EmployeeRow = { Id: number; FullName: string; DeptTypeName: string | null; DeptName: string | null; Designation: string | null; Status: boolean | null };

async function employeesByMobile(dbx: Db, m: string) {
  return dbx.query<EmployeeRow>(
    `SELECT e.Id, e.FullName, e.Designation, e.Status, ${EMPLOYEE_DEPT_COLS}
     FROM ${EMPLOYEE_DEPT_SQL} WHERE ${phone10Sql('e.Phone')} = @m ORDER BY e.Id`,
    { m },
  );
}

export async function findPartner(dbx: Db, m: string) {
  const rows = await employeesByMobile(dbx, m);
  const e = rows.find(r => isPartnerRow(r) && r.Status !== false);
  return e
    ? { employeeId: e.Id, name: e.FullName, partnerType: partnerTypeOf(e.DeptTypeName, e.DeptName), partnerCategory: e.DeptName || 'Other' }
    : null;
}

export async function findDeliveryEmployee(dbx: Db, m: string) {
  const rows = await employeesByMobile(dbx, m);
  const e = rows.find(r => [r.DeptTypeName, r.DeptName, r.Designation].some(v => lc(v).includes(DELIVERY_DEPARTMENT_MATCH)));
  if (!e) throw forbidden('This number is not registered as a delivery partner');
  if (e.Status === false) throw forbidden('Your delivery account is inactive. Contact HARDVO support.');
  return { employeeId: e.Id, name: e.FullName };
}

const isUniqueViolation = (err: any) => err?.number === 2627 || err?.number === 2601;

export async function findOrCreateCustomer(dbx: Db, m: string, fullName?: string | null) {
  const existing = await dbx.one<{ Id: number; FullName: string | null; Status: boolean | null }>(
    `SELECT TOP 1 Id, FullName, Status FROM Customer WHERE ${phone10Sql('Mobile')} = @m ORDER BY ISNULL(Status, 1) DESC, Id`,
    { m },
  );
  if (existing) {
    if (existing.Status === false) throw forbidden('This account is blocked. Contact HARDVO support.');
    return { customerId: existing.Id, name: existing.FullName, isNew: false };
  }
  // Customer.Username is UNIQUE (and a UNIQUE column allows only one NULL), so it must be set.
  for (const username of [m, `${m}-${Date.now().toString(36)}`]) {
    try {
      const row = await dbx.one<{ Id: number }>(
        `INSERT INTO Customer (FullName, Username, Mobile, Status, CreatedDate, CreatedBy)
         VALUES (@name, @username, @m, 1, GETDATE(), @actor);
         SELECT CAST(SCOPE_IDENTITY() AS int) AS Id;`,
        { name: fullName ?? null, username, m, actor: APP_ACTOR },
      );
      return { customerId: row!.Id, name: fullName ?? null, isNew: true };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
  throw new Error('Could not create customer account');
}
