/**
 * Delivery location / addresses (5, 37) and Profile (48, 49).
 * CustomerAddress has no pincode column: the pincode is stored inside FullAddress and parsed back out.
 */
import { Router } from 'express';
import { z } from 'zod';
import { db, withTx } from '../db/pool';
import { appUser, requireApp } from '../lib/auth';
import { forbidden, notFound } from '../lib/errors';
import { parse } from '../lib/validate';
import { APP_ACTOR } from '../config/constants';
import { EMPLOYEE_DEPT_COLS, EMPLOYEE_DEPT_SQL } from '../lib/identity';

export const accountRouter = Router();
accountRouter.use(requireApp);

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------
const PIN_RE = /\b(\d{6})\b(?!.*\b\d{6}\b)/;

export function addressOut(a: any) {
  if (!a) return null;
  return {
    id: a.Id,
    fullName: a.FullName,
    mobile: a.Mobile,
    houseNo: a.HouseNo,
    floorNo: a.FloorNo,
    landmark: a.Landmark,
    addressType: a.AddressType,
    fullAddress: a.FullAddress,
    pincode: a.FullAddress?.match(PIN_RE)?.[1] ?? null,
    latitude: a.Latitude ? Number(a.Latitude) : null,
    longitude: a.Longitude ? Number(a.Longitude) : null,
    isDefault: !!a.IsDefault,
  };
}

export const ADDRESS_COLS = `Id, FullName, Mobile, HouseNo, FloorNo, Landmark, AddressType, FullAddress, Latitude, Longitude, IsDefault`;

const addressBody = z.object({
  fullName: z.string().trim().min(1).max(200),
  mobile: z.string().trim().regex(/^[0-9+\-\s]{10,20}$/, 'Enter a valid mobile number'),
  houseNo: z.string().trim().max(200).optional(),
  floorNo: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(300).optional(),
  addressType: z.string().trim().max(50).default('Home'),
  fullAddress: z.string().trim().min(5).max(2000),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  isDefault: z.boolean().default(false),
});

const withPin = (full: string, pin: string) => (full.match(PIN_RE)?.[1] === pin ? full : `${full.replace(/[\s,]+$/, '')}, PIN ${pin}`);

accountRouter.get('/addresses', async (req, res) => {
  const u = appUser(req);
  const rows = await db.query(
    `SELECT ${ADDRESS_COLS} FROM CustomerAddress WHERE CustomerId = @cid AND Status = 1 ORDER BY IsDefault DESC, Id DESC`,
    { cid: u.customerId },
  );
  res.json({ items: rows.map(addressOut) });
});

accountRouter.post('/addresses', async (req, res) => {
  const u = appUser(req);
  const b = parse(addressBody, req.body);
  const created = await withTx(async tx => {
    const count = await tx.one<{ n: number }>(`SELECT COUNT(*) AS n FROM CustomerAddress WHERE CustomerId = @cid AND Status = 1`, { cid: u.customerId });
    const makeDefault = b.isDefault || (count?.n ?? 0) === 0;
    if (makeDefault) await tx.exec(`UPDATE CustomerAddress SET IsDefault = 0 WHERE CustomerId = @cid AND IsDefault = 1`, { cid: u.customerId });
    return tx.one(
      `INSERT INTO CustomerAddress (CustomerId, FullName, Mobile, HouseNo, FloorNo, Landmark, AddressType, FullAddress, Latitude, Longitude,
                                    IsDefault, Status, CreatedDate, CreatedBy)
       VALUES (@cid, @fullName, @mobile, @houseNo, @floorNo, @landmark, @addressType, @fullAddress, @lat, @lng, @def, 1, GETDATE(), @actor);
       SELECT ${ADDRESS_COLS} FROM CustomerAddress WHERE Id = SCOPE_IDENTITY();`,
      {
        cid: u.customerId, fullName: b.fullName, mobile: b.mobile, houseNo: b.houseNo, floorNo: b.floorNo, landmark: b.landmark,
        addressType: b.addressType, fullAddress: withPin(b.fullAddress, b.pincode),
        lat: b.latitude?.toString(), lng: b.longitude?.toString(), def: makeDefault, actor: APP_ACTOR,
      },
    );
  });
  res.status(201).json(addressOut(created));
});

const idParam = z.object({ id: z.coerce.number().int().positive() });

async function ownAddress(customerId: number, id: number) {
  const a = await db.one(`SELECT ${ADDRESS_COLS}, CustomerId FROM CustomerAddress WHERE Id = @id AND Status = 1`, { id });
  if (!a) throw notFound('Address not found');
  if (a.CustomerId !== customerId) throw forbidden();
  return a;
}

accountRouter.put('/addresses/:id', async (req, res) => {
  const u = appUser(req);
  const { id } = parse(idParam, req.params);
  const b = parse(addressBody, req.body);
  await ownAddress(u.customerId, id);
  const updated = await withTx(async tx => {
    if (b.isDefault) await tx.exec(`UPDATE CustomerAddress SET IsDefault = 0 WHERE CustomerId = @cid AND IsDefault = 1 AND Id <> @id`, { cid: u.customerId, id });
    return tx.one(
      `UPDATE CustomerAddress SET FullName = @fullName, Mobile = @mobile, HouseNo = @houseNo, FloorNo = @floorNo, Landmark = @landmark,
              AddressType = @addressType, FullAddress = @fullAddress, Latitude = @lat, Longitude = @lng,
              IsDefault = CASE WHEN @def = 1 THEN 1 ELSE IsDefault END, UpdatedDate = GETDATE(), UpdatedBy = @actor
       WHERE Id = @id;
       SELECT ${ADDRESS_COLS} FROM CustomerAddress WHERE Id = @id;`,
      {
        id, fullName: b.fullName, mobile: b.mobile, houseNo: b.houseNo, floorNo: b.floorNo, landmark: b.landmark, addressType: b.addressType,
        fullAddress: withPin(b.fullAddress, b.pincode), lat: b.latitude?.toString(), lng: b.longitude?.toString(), def: b.isDefault, actor: APP_ACTOR,
      },
    );
  });
  res.json(addressOut(updated));
});

accountRouter.post('/addresses/:id/default', async (req, res) => {
  const u = appUser(req);
  const { id } = parse(idParam, req.params);
  await ownAddress(u.customerId, id);
  await withTx(async tx => {
    await tx.exec(`UPDATE CustomerAddress SET IsDefault = 0 WHERE CustomerId = @cid AND IsDefault = 1`, { cid: u.customerId });
    await tx.exec(`UPDATE CustomerAddress SET IsDefault = 1, UpdatedDate = GETDATE(), UpdatedBy = @actor WHERE Id = @id`, { id, actor: APP_ACTOR });
  });
  res.json({ ok: true });
});

/** Soft delete (Status = 0) — old orders keep pointing at the address. */
accountRouter.delete('/addresses/:id', async (req, res) => {
  const u = appUser(req);
  const { id } = parse(idParam, req.params);
  const a = await ownAddress(u.customerId, id);
  await withTx(async tx => {
    await tx.exec(`UPDATE CustomerAddress SET Status = 0, IsDefault = 0, UpdatedDate = GETDATE(), UpdatedBy = @actor WHERE Id = @id`, { id, actor: APP_ACTOR });
    if (a.IsDefault) {
      await tx.exec(
        `UPDATE CustomerAddress SET IsDefault = 1 WHERE Id = (SELECT TOP 1 Id FROM CustomerAddress WHERE CustomerId = @cid AND Status = 1 ORDER BY Id DESC)`,
        { cid: u.customerId },
      );
    }
  });
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
accountRouter.get('/profile', async (req, res) => {
  const u = appUser(req);
  const c = await db.one(
    `SELECT FullName, Email, Mobile, Alternatephone, Gender, DOB, ProfileImage, ReferralCode, WalletBalance, CreatedDate
     FROM Customer WHERE Id = @id`,
    { id: u.customerId },
  );
  if (!c) throw notFound('Profile not found');
  res.json({
    userType: u.userType,
    partnerType: u.partnerType ?? null,
    fullName: c.FullName,
    email: c.Email,
    mobile: c.Mobile,
    alternatePhone: c.Alternatephone,
    gender: c.Gender,
    dob: c.DOB,
    profileImage: c.ProfileImage,
    referralCode: c.ReferralCode,
    walletBalance: c.WalletBalance === null ? 0 : Number(c.WalletBalance),
    memberSince: c.CreatedDate,
  });
});

const profileBody = z.object({
  fullName: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().email().max(200).optional(),
  alternatePhone: z.string().trim().regex(/^[0-9+\-\s]{10,15}$/).optional(),
  gender: z.string().trim().max(20).optional(),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
  profileImage: z.string().url().max(500).optional(),
});

accountRouter.put('/profile', async (req, res) => {
  const u = appUser(req);
  const b = parse(profileBody, req.body);
  await db.exec(
    `UPDATE Customer SET
       FullName = COALESCE(@fullName, FullName), Email = COALESCE(@email, Email), Alternatephone = COALESCE(@alt, Alternatephone),
       Gender = COALESCE(@gender, Gender), DOB = COALESCE(TRY_CONVERT(date, @dob), DOB), ProfileImage = COALESCE(@img, ProfileImage),
       UpdatedDate = GETDATE(), UpdatedBy = @actor
     WHERE Id = @id`,
    { id: u.customerId, fullName: b.fullName, email: b.email, alt: b.alternatePhone, gender: b.gender, dob: b.dob, img: b.profileImage, actor: APP_ACTOR },
  );
  res.json({ ok: true });
});

/** Partner information (49) — non-sensitive Employees fields only (no salary, Aadhaar, PAN, DOB, password). */
accountRouter.get('/profile/partner', async (req, res) => {
  const u = appUser(req);
  if (u.userType !== 'partner' || !u.employeeId) throw forbidden('Partner account required');
  const e = await db.one(
    `SELECT e.EmployeeCode, e.FullName, e.Designation, e.SocietyName, e.City, e.StateName, e.JoiningDate, e.ProfileImage, ${EMPLOYEE_DEPT_COLS}
     FROM ${EMPLOYEE_DEPT_SQL} WHERE e.Id = @id`,
    { id: u.employeeId },
  );
  if (!e) throw notFound('Partner profile not found');
  res.json({
    partnerType: u.partnerType,
    partnerCode: e.EmployeeCode,
    name: e.FullName,
    category: e.DeptName || 'Other',
    designation: e.Designation,
    society: e.SocietyName,
    city: e.City,
    state: e.StateName,
    partnerSince: e.JoiningDate,
    profileImage: e.ProfileImage,
  });
});
