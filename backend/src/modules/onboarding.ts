/**
 * Onboarding after OTP login. The choices are dynamic, from the Admin CRM lookup tables:
 *  - Customer (always first, not a DB type) → nothing is stored here (Customer row exists from /auth/login).
 *  - Every EmployeesDepartmentType except internal ones (Employee, delivery) → registration form, saved as an
 *    Employees row: DepartmentType = that type id, DepartmentName = an EmployeesDepartmentName id of that type.
 *
 * New applications are saved with Status = PARTNER_APPLICATION_STATUS (0 = waiting for HARDVO to verify).
 * Partner prices start only when the Admin CRM sets Status = 1 (findPartner ignores inactive rows);
 * /auth/refresh then upgrades the session to 'partner' automatically.
 */
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/pool';
import { appUser, requireApp } from '../lib/auth';
import { EMPLOYEE_DEPT_COLS, EMPLOYEE_DEPT_SQL, isAppRoleType, phone10Sql, isPartnerRow, partnerTypeOf } from '../lib/identity';
import { badRequest, conflict } from '../lib/errors';
import { parse } from '../lib/validate';
import { APP_ACTOR, PARTNER_APPLICATION_STATUS } from '../config/constants';

export const onboardingRouter = Router();
onboardingRouter.use(requireApp);

type AppRow = {
  Id: number;
  DepartmentTypeId: number | null;
  DeptTypeName: string | null;
  DeptName: string | null;
  Status: boolean | null;
  CreatedDate: Date | null;
};

/** The partner-type Employees row for this mobile (active or waiting), if any. */
async function findApplication(mobile: string) {
  const rows = await db.query<AppRow>(
    `SELECT e.Id, e.Status, e.CreatedDate, e.DepartmentType AS DepartmentTypeId, ${EMPLOYEE_DEPT_COLS} FROM ${EMPLOYEE_DEPT_SQL} WHERE ${phone10Sql('e.Phone')} = @m ORDER BY e.Id`,
    { m: mobile },
  );
  const r = rows.find(x => isPartnerRow(x));
  if (!r) return null;
  return {
    departmentTypeId: r.DepartmentTypeId,
    typeName: r.DeptTypeName,
    partnerType: partnerTypeOf(r.DeptTypeName, r.DeptName),
    status: r.Status === false ? ('pending' as const) : ('active' as const),
    submittedAt: r.CreatedDate,
  };
}

type Dept = { id: number; name: string };
type RoleOption = { id: number; name: string; departments: Dept[] };

/** App roles = EmployeesDepartmentType rows (minus internal ones), each with its EmployeesDepartmentName rows. */
async function roleOptions(): Promise<RoleOption[]> {
  const types = await db.query<{ DepartmentTypeId: number; DepartmentTypeName: string }>(
    `SELECT DepartmentTypeId, DepartmentTypeName FROM EmployeesDepartmentType ORDER BY DepartmentTypeId`,
  );
  const names = await db.query<{ DepartmentId: number; DepartmentName: string; DepartmentTypeId: number | null }>(
    `SELECT DepartmentId, DepartmentName, DepartmentTypeId FROM EmployeesDepartmentName ORDER BY DepartmentId`,
  );
  return types
    .filter(t => isAppRoleType(t.DepartmentTypeName))
    .map(t => ({
      id: t.DepartmentTypeId,
      name: t.DepartmentTypeName,
      departments: names.filter(n => n.DepartmentTypeId === t.DepartmentTypeId).map(n => ({ id: n.DepartmentId, name: n.DepartmentName })),
    }));
}

/** GET /onboarding/options — role choices (department types) with their department names, for the role screen and form. */
onboardingRouter.get('/options', async (_req, res) => {
  res.json({ types: await roleOptions() });
});

/** GET /onboarding — has this number already registered as a partner / AoA-RWA or contractor? */
onboardingRouter.get('/', async (req, res) => {
  const u = appUser(req);
  res.json({ application: await findApplication(u.mobile) });
});

const opt = (max: number) => z.string().trim().max(max).optional().transform(v => (v ? v : undefined));
const phoneOpt = z
  .string()
  .trim()
  .optional()
  .transform(v => (v ? v.replace(/\D/g, '').slice(-10) : undefined))
  .refine(v => v === undefined || /^[6-9]\d{9}$/.test(v), 'Enter a valid 10-digit mobile number');

const partnerBody = z
  .object({
    /** EmployeesDepartmentType.DepartmentTypeId (from GET /onboarding/options). */
    departmentTypeId: z.coerce.number().int().positive(),
    fullName: z.string().trim().min(2, 'Enter your full name').max(200),
    email: z.string().trim().email('Enter a valid email').max(200).optional().or(z.literal('').transform(() => undefined)),
    gender: opt(20),
    /** YYYY-MM-DD */
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be YYYY-MM-DD').optional().or(z.literal('').transform(() => undefined)),
    /** EmployeesDepartmentName.DepartmentId of that type (from GET /onboarding/options). */
    departmentId: z.coerce.number().int().positive().optional(),
    /** Society / RWA / firm / shop name. */
    societyName: opt(250),
    addressLine: z.string().trim().min(5, 'Enter your full address').max(2000),
    city: z.string().trim().min(2, 'Enter your city').max(100),
    stateName: z.string().trim().min(2, 'Enter your state').max(100),
    zipCode: z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
    countryName: z.string().trim().max(100).default('India'),
    aadharNumber: z
      .string()
      .trim()
      .optional()
      .transform(v => (v ? v.replace(/\s/g, '') : undefined))
      .refine(v => v === undefined || /^\d{12}$/.test(v), 'Aadhaar number must be 12 digits'),
    panNumber: z
      .string()
      .trim()
      .optional()
      .transform(v => (v ? v.toUpperCase() : undefined))
      .refine(v => v === undefined || /^[A-Z]{5}\d{4}[A-Z]$/.test(v), 'Enter a valid PAN (e.g. ABCDE1234F)'),
    emergencyContactName: opt(150),
    emergencyContactPhone: phoneOpt,
    alternatePhone: phoneOpt,
  });

const isUniqueViolation = (err: any) => err?.number === 2627 || err?.number === 2601;

/** POST /onboarding/partner — save the registration form as an Employees row. */
onboardingRouter.post('/partner', async (req, res) => {
  const u = appUser(req);
  const b = parse(partnerBody, req.body);
  const existing = await findApplication(u.mobile);
  if (existing) throw conflict('This number is already registered with HARDVO', { application: existing });

  const type = (await roleOptions()).find(t => t.id === b.departmentTypeId);
  if (!type) throw badRequest('Choose how you use HARDVO', [{ field: 'departmentTypeId', message: 'Choose a valid account type' }]);
  const { departments } = type;
  // Must be one of this role's departments; a single choice is picked automatically.
  let departmentId: number | null = null;
  if (b.departmentId) {
    if (!departments.some(d => d.id === b.departmentId)) throw badRequest('Choose a valid category', [{ field: 'departmentId', message: 'Choose a valid category' }]);
    departmentId = b.departmentId;
  } else if (departments.length === 1) {
    departmentId = departments[0].id;
  } else if (departments.length > 1) {
    throw badRequest('Choose your category', [{ field: 'departmentId', message: 'Choose your category' }]);
  }
  const params = {
    name: b.fullName,
    phone: u.mobile,
    email: b.email ?? null,
    gender: b.gender ?? null,
    dob: b.dateOfBirth ?? null,
    deptType: type.id,
    deptName: departmentId,
    address: b.addressLine,
    society: b.societyName ?? null,
    city: b.city,
    state: b.stateName,
    zip: b.zipCode,
    country: b.countryName || 'India',
    aadhar: b.aadharNumber ?? null,
    pan: b.panNumber ?? null,
    ecName: b.emergencyContactName ?? null,
    ecPhone: b.emergencyContactPhone ?? null,
    alt: b.alternatePhone ?? null,
    status: PARTNER_APPLICATION_STATUS,
  };

  // EmployeeCode is NOT NULL + UNIQUE.
  let saved = false;
  for (const code of [`APP-${u.mobile}`, `APP-${u.mobile}-${Date.now().toString(36).toUpperCase()}`]) {
    try {
      await db.exec(
        `INSERT INTO Employees (EmployeeCode, FullName, Phone, Email, Gender, DateOfBirth, DepartmentType, DepartmentName, Designation,
                                AddressLine, SocietyName, City, StateName, ZipCode, CountryName, AadharNumber, PanNumber,
                                EmergencyContactName, EmergencyContactPhone, Alternatephone, Status, CreatedDate)
         VALUES (@code, @name, @phone, @email, @gender, TRY_CONVERT(date, @dob), @deptType, @deptName, NULL,
                 @address, @society, @city, @state, @zip, @country, @aadhar, @pan,
                 @ecName, @ecPhone, @alt, @status, GETDATE())`,
        { ...params, code },
      );
      saved = true;
      break;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
  if (!saved) throw new Error('Could not save the partner registration');

  // Use the name on the customer account too, if it has none yet.
  await db.exec(
    `UPDATE Customer SET FullName = @name, UpdatedDate = GETDATE(), UpdatedBy = @actor WHERE Id = @id AND (FullName IS NULL OR LTRIM(RTRIM(FullName)) = '')`,
    { id: u.customerId, name: b.fullName, actor: APP_ACTOR },
  );

  res.status(201).json({ application: await findApplication(u.mobile) });
});
