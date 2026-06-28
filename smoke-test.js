require('dotenv').config();
const PORT = 4001;
process.env.PORT = PORT;

const app = require('./src/server');

const BASE = `http://localhost:${PORT}`;

function log(label, data) {
  console.log(`\n=== ${label} ===`);
  console.log(JSON.stringify(data, null, 2));
}

async function req(method, path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function main() {
  await new Promise((r) => setTimeout(r, 300)); // let the server finish starting

  // 1. Admin login
  let r = await req('POST', '/api/auth/login', { role: 'admin', email: 'priya.nair@aajtak.com', password: 'ChangeThisPassword123' });
  log('1. Admin login', r);
  const adminToken = r.data.token;
  if (!adminToken) throw new Error('Admin login failed');

  // 2. Wrong password
  r = await req('POST', '/api/auth/login', { role: 'admin', email: 'priya.nair@aajtak.com', password: 'wrong' });
  log('2. Wrong password (expect 401)', r);

  // 3. List vendors as admin
  r = await req('GET', '/api/vendors', null, adminToken);
  log(`3. List vendors as admin (count=${r.data.length})`, { status: r.status, count: r.data.length, firstVendorName: r.data[0]?.name });

  // 4. Approver login
  r = await req('POST', '/api/auth/login', { role: 'approver', email: 's.iyer@aajtak.com', password: 'ChangeThisPassword123' });
  const approverToken = r.data.token;
  log('4. Approver login', { status: r.status, hasToken: Boolean(approverToken) });

  // 5. Escalations queue
  r = await req('GET', '/api/escalations', null, approverToken);
  log('5. Escalations queue', r.data);
  const openEscalation = r.data.find((e) => e.status === 'open');

  // 6. Claim + approve with justification
  r = await req('POST', `/api/escalations/${openEscalation.id}/claim`, null, approverToken);
  log('6. Claim escalation', r);
  r = await req('POST', `/api/escalations/${openEscalation.id}/approve`, { justification: 'Confirmed by phone, GSTIN reactivated.' }, approverToken);
  log('6b. Approve with justification', r);

  // 7. Approve WITHOUT justification (should 400)
  const secondOpen = (await req('GET', '/api/escalations', null, approverToken)).data.find((e) => e.status === 'open');
  if (secondOpen) {
    await req('POST', `/api/escalations/${secondOpen.id}/claim`, null, approverToken);
    r = await req('POST', `/api/escalations/${secondOpen.id}/approve`, {}, approverToken);
    log('7. Approve without justification (expect 400)', r);
  }

  // 8. Admin-assisted entry — standard type, triggers FAIL on purpose
  r = await req('POST', '/api/vendors/assisted-entry', { type: 'standard', name: 'Test Failing Vendor', pan: 'FAILPAN123' }, adminToken);
  log('8. Admin-assisted entry with FAIL trigger (expect non_compliant, awaiting Level 1 decision)', r);
  const failingVendorId = r.data.vendorId;

  // 8b. Admin reviews it and explicitly decides to escalate — this is the deliberate decision step.
  r = await req('POST', `/api/vendors/${failingVendorId}/escalate`, null, adminToken);
  log('8b. Admin explicitly escalates the non-compliant vendor to Level 2', r);

  // 9. Admin-assisted entry — dummy/internal, never escalates
  r = await req('POST', '/api/vendors/assisted-entry', { type: 'dummy_internal', name: 'Petty Cash Test' }, adminToken);
  log('9. Admin-assisted entry dummy/internal (expect ready_to_create)', r);

  // 10. Invite a new vendor + full registration + set-password flow
  r = await req('POST', '/api/vendors/invite', { name: 'Meridian Print & Packaging Co.' }, adminToken);
  log('10. Invite new vendor', r);
  const inviteToken = r.data.inviteToken;
  const newVendorId = r.data.vendorId;

  r = await req('GET', `/api/auth/invite/${inviteToken}`);
  log('10b. Look up invite (public, no auth)', r);

  r = await req('POST', `/api/auth/invite/${inviteToken}/set-password`, { email: 'meridian.print@vendor.com', password: 'vendorPass123' });
  log('10c. Set password on first login', r);
  const vendorToken = r.data.token;

  r = await req('POST', `/api/vendors/${newVendorId}/submit-registration`, {
    name: 'Meridian Print & Packaging Co.', category: 'Print & packaging', vendor_type: 'standard',
    pan: 'AABCM5566P', gstin: '07AABCM5566P1Z1',
    contact_name: 'Test Contact', contact_email: 'contact@meridianprint.com', contact_phone: '+91 9000000000',
    registered_address: '123 Print Lane', registered_state: 'Delhi', postal_code: '110001',
    account_number: '111222333', ifsc: 'HDFC0009999', bank_address: 'HDFC Bank, Delhi',
    insurance_ack: true, grievance_ack: true, coc_policy_ack: true,
  }, vendorToken);
  log('10d. Submit registration (clean PAN/GST, expect ready_to_create)', r);

  // 11. Vendor modification — low risk field + blocked state field
  r = await req('PATCH', `/api/vendors/${newVendorId}/modify`, { contact_phone: '+91 9999999999' }, vendorToken);
  log('11. Modify low-risk field', r);

  r = await req('PATCH', `/api/vendors/${newVendorId}/modify`, { registered_state: 'Maharashtra' }, vendorToken);
  log('11b. Try to modify BLOCKED state field (expect 400)', r);

  r = await req('PATCH', `/api/vendors/${newVendorId}/modify`, { account_number: 'FAILACCOUNT' }, vendorToken);
  log('11c. Modify high-risk field with FAIL trigger (expect escalated)', r);

  // 12. Leadership: assign duty, promote, add admin
  r = await req('POST', '/api/admins/assign-duty', { adminId: (await req('GET', '/api/admins', null, adminToken)).data.find(a => a.name === 'Rohit Sharma').id }, adminToken);
  log('12. Super Admin assigns duty temporarily', r);

  r = await req('POST', '/api/admins/reclaim-duty', null, adminToken);
  log('12b. Reclaim duty', r);

  const rohitId = (await req('GET', '/api/admins', null, adminToken)).data.find(a => a.name === 'Rohit Sharma').id;
  r = await req('POST', '/api/admins/promote', { adminId: rohitId }, approverToken);
  log('13. Approver promotes Rohit to Super Admin', r);

  r = await req('POST', '/api/admins', { name: 'Neha Kapoor', email: 'neha.kapoor@aajtak.com', password: 'ChangeThisPassword123', designateSuper: false }, approverToken);
  log('14. Approver adds a new admin', r);

  // 15. Audit log
  r = await req('GET', '/api/audit-log?filter=all', null, adminToken);
  log(`15. Audit log (count=${r.data.length})`, r.data.slice(0, 5));

  // 16. Company codes + extend
  r = await req('GET', '/api/company-codes', null, adminToken);
  log('16. Company codes', r.data);

  const sharmaVendor = (await req('GET', '/api/vendors', null, adminToken)).data.find(v => v.name.includes('Sharma Print'));
  r = await req('POST', `/api/vendors/${sharmaVendor.id}/extend-company-codes`, { companyCodeIds: ['digital', 'lmil'] }, adminToken);
  log('17. Extend Sharma Print to Digital (same entity) + Living Media (different entity)', r);

  // 18. Foreign vendor SAP close
  const meridianVendor = (await req('GET', '/api/vendors', null, adminToken)).data.find(v => v.name.includes('Meridian Media'));
  r = await req('POST', `/api/vendors/${meridianVendor.id}/create-in-sap`, null, adminToken);
  log('18. Try create-in-sap on a FOREIGN vendor (expect 400)', r);
  r = await req('POST', `/api/vendors/${meridianVendor.id}/close-foreign`, { sapCode: '2123456789' }, adminToken);
  log('18b. Close foreign vendor with manual SAP code', r);

  console.log('\n\nALL TESTS COMPLETED');
  process.exit(0);
}

main().catch((e) => {
  console.error('TEST FAILED:', e);
  process.exit(1);
});
