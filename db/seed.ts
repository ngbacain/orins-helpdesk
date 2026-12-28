import { sql } from 'drizzle-orm';
import { hashCredential } from '../apps/api/credentials.js';
import { exampleApprovalPolicy, type Role } from '../packages/contracts.js';
import type { Database } from './database.js';

export async function seed(db: Database, password: string, crewPin: string, soPin: string) {
  if (password.length < 12 || !/^\d{6,12}$/.test(crewPin) || !/^\d{6,12}$/.test(soPin) || crewPin === soPin) {
    throw new Error('Seed membutuhkan password minimal 12 karakter dan dua PIN numerik berbeda (6–12 digit)');
  }
  const accounts: [string, Role, string | null, string | null][] = [
    ['outlet-a', 'outlet', 'outlet-a', null], ['outlet-b', 'outlet', 'outlet-b', null],
    ['sa-a', 'sa', null, null], ['sa-cadangan', 'sa', null, null], ['sa-b', 'sa', null, null],
    ['agent', 'agent', null, null], ['it-supervisor', 'it_supervisor', null, null],
    ['management', 'management', null, null], ['admin', 'admin', null, null],
  ];
  const passwordHashes = await Promise.all(accounts.map(() => hashCredential(password)));
  const crewHash = await hashCredential(crewPin);
  const soHash = await hashCredential(soPin);
  await db.transaction(async tx => {
    await tx.execute(sql`INSERT INTO areas (public_id,name) VALUES ('area-a','CONTOH Area A'), ('area-b','CONTOH Area B') ON CONFLICT DO NOTHING`);
    await tx.execute(sql`INSERT INTO outlets (public_id,area_id,name) VALUES ('outlet-a','area-a','CONTOH Outlet A'), ('outlet-b','area-b','CONTOH Outlet B') ON CONFLICT DO NOTHING`);
    await tx.execute(sql`INSERT INTO departments (public_id,name) VALUES ('office','CONTOH Office') ON CONFLICT DO NOTHING`);
    await tx.execute(sql`INSERT INTO teams (public_id,name) VALUES ('it-ops','CONTOH IT Ops'), ('it-dev','CONTOH IT Developer') ON CONFLICT DO NOTHING`);
    for (const [index, [id, role, outlet, department]] of accounts.entries()) {
      await tx.execute(sql`INSERT INTO accounts (public_id,email,display_name,password_hash,role,outlet_id,department_id)
        VALUES (${id},${id + '@contoh.invalid'},${'CONTOH ' + id},${passwordHashes[index]!},${role},${outlet},${department})
        ON CONFLICT DO NOTHING`);
    }
    await tx.execute(sql`INSERT INTO area_members VALUES ('area-a','sa-a'), ('area-a','sa-cadangan'), ('area-b','sa-b') ON CONFLICT DO NOTHING`);
    await tx.execute(sql`INSERT INTO team_members VALUES ('it-ops','agent'), ('it-ops','it-supervisor') ON CONFLICT DO NOTHING`);
    await tx.execute(sql`INSERT INTO outlet_identities (public_id,display_name,pin_hash,pin_change_required) VALUES
      ('crew-a','CONTOH Crew A',${crewHash},false), ('crew-b','CONTOH Crew B',${crewHash},false),
      ('so-demo','CONTOH SO',${soHash},true)
      ON CONFLICT DO NOTHING`);
    await tx.execute(sql`INSERT INTO outlet_roles (identity_id,outlet_id,role) VALUES ('crew-a','outlet-a','crew'), ('crew-b','outlet-b','crew'),
      ('so-demo','outlet-a','so'), ('so-demo','outlet-b','so') ON CONFLICT DO NOTHING`);
    await tx.execute(sql`INSERT INTO categories (public_id,name,kind,team_id,default_priority,photo_required,audience) VALUES
      ('pos-void','Void Transaksi','void','it-ops',2,true,'outlet'),
      ('menu-open','Buka Menu','menu_open','it-ops',2,false,'outlet'),
      ('menu-close','Tutup Menu','menu_close','it-ops',2,false,'outlet'),
      ('outlet-incident','CONTOH IT Outlet','incident','it-ops',3,false,'outlet'),
      ('office-incident','CONTOH IT Office','incident','it-ops',3,false,'office'),
      ('office-request','CONTOH Permintaan Akses','request','it-ops',4,false,'office') ON CONFLICT DO NOTHING`);
    await tx.execute(sql`INSERT INTO settings (name,value) VALUES ('approval_policy',${JSON.stringify(exampleApprovalPolicy)}::jsonb),
      ('workflow_policy','{"label":"CONTOH","closeDays":3,"reopenDays":7,"evidenceRetentionDays":180}'::jsonb)
      ON CONFLICT DO NOTHING`);
    await tx.execute(sql`INSERT INTO approval_routes (area_id,primary_id,substitute_id,escalation_id)
      VALUES ('area-a','sa-a','sa-cadangan','admin'), ('area-b','sa-b',NULL,'admin') ON CONFLICT DO NOTHING`);
  });
  console.log('Seed CONTOH diterapkan');
}
