import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthService } from '../src/core/auth/authService';
import { SalaryPilotDatabase } from '../src/core/db/database';
import { MemoryStorageDriver } from '../src/core/db/storageDriver';
import {
  extractTextFromPdfBuffer,
  parsePayslipText,
  validatePayslipFileMeta,
} from '../src/core/payslip/payslipExtractor';
import {
  PayslipService,
  buildMonthlyPayslipTrends,
  comparePayslipToStructure,
} from '../src/core/payslip/payslipService';
import {
  SalaryService,
  getEffectiveSalaryStructure,
  getSalaryStructureForMonth,
  summarizeSalaryStructure,
} from '../src/core/salary/salaryService';

test('SalaryService preserves immutable history, resolves effective dates, and encrypts vault storage', async () => {
  const driver = new MemoryStorageDriver();
  const db = new SalaryPilotDatabase(driver);
  const auth = new AuthService(db);
  const salarySvc = new SalaryService(db);

  const reg = await auth.register({
    email: 'ama.boateng@factory.com.gh',
    password: 'Password123',
    fullName: 'Ama Boateng',
    department: 'Production',
    jobTitle: 'Line Operator',
  });

  // Validation rejects invalid inputs
  await assert.rejects(() =>
    salarySvc.recordSalaryStructure(reg.session, {
      effectiveDate: '2026-13-40',
      changeType: 'initial',
      reason: 'Initial',
      department: 'Production',
      jobTitle: 'Line Operator',
      employmentCategory: 'Production-Line Staff',
      basicSalary: 3200,
      positionAllowance: 200,
      otherAllowances: [],
      bonuses: [],
      specialEarnings: [],
      deductions: [],
      ssnitInfo: {
        ssnitNumber: '',
        employeeContributionAmount: null,
        employerContributionAmount: null,
        tier3VoluntaryAmount: null,
        notes: '',
      },
      payeInfo: {
        tinNumber: '',
        declaredMonthlyPaye: null,
        taxReliefAmount: null,
        notes: '',
      },
    })
  );

  await assert.rejects(() =>
    salarySvc.recordSalaryStructure(reg.session, {
      effectiveDate: '2026-01-01',
      changeType: 'initial',
      reason: 'Initial',
      department: 'Production',
      jobTitle: 'Line Operator',
      employmentCategory: 'Production-Line Staff',
      basicSalary: 0,
      positionAllowance: 0,
      otherAllowances: [],
      bonuses: [],
      specialEarnings: [],
      deductions: [],
      ssnitInfo: {
        ssnitNumber: '',
        employeeContributionAmount: null,
        employerContributionAmount: null,
        tier3VoluntaryAmount: null,
        notes: '',
      },
      payeInfo: {
        tinNumber: '',
        declaredMonthlyPaye: null,
        taxReliefAmount: null,
        notes: '',
      },
    })
  );

  // 1. Record initial salary effective 2026-01-01
  const step1 = await salarySvc.recordSalaryStructure(
    reg.session,
    {
      effectiveDate: '2026-01-01',
      changeType: 'initial',
      reason: 'Initial appointment',
      department: 'Production',
      jobTitle: 'Line Operator',
      employmentCategory: 'Production-Line Staff',
      basicSalary: 3000,
      positionAllowance: 300,
      otherAllowances: [
        {
          name: 'Transport Allowance',
          category: 'allowance',
          mode: 'fixed',
          amount: 250,
        },
        {
          name: 'Shift Bonus',
          category: 'allowance',
          mode: 'percentage',
          amount: 300,
          percentageValue: 10,
          percentageAppliesTo: 'basic',
        },
      ],
      bonuses: [
        {
          name: 'Attendance Bonus',
          category: 'bonus',
          mode: 'fixed',
          amount: 200,
        },
      ],
      specialEarnings: [],
      deductions: [
        {
          name: 'Staff Welfare',
          category: 'deduction',
          mode: 'fixed',
          amount: 50,
        },
      ],
      ssnitInfo: {
        ssnitNumber: 'C123456789012',
        employeeContributionAmount: 165,
        employerContributionAmount: 390,
        tier3VoluntaryAmount: null,
        notes: '',
      },
      payeInfo: {
        tinNumber: 'P0011223344',
        declaredMonthlyPaye: 280,
        taxReliefAmount: null,
        notes: '',
      },
    },
    '2026-06-01'
  );

  assert.equal(step1.session.vault.salaryHistory.length, 1);
  const s1Summary = summarizeSalaryStructure(step1.created);
  // 3000 + 300 + (250 + 300) + 200 = 4050
  assert.equal(s1Summary.declaredGrossEarnings, 4050);
  // 50 + 165 + 280 = 495
  assert.equal(s1Summary.declaredTotalDeductions, 495);
  assert.equal(s1Summary.declaredBaselineNet, 3555);

  // 2. Record promotion effective 2026-08-01 and future increment effective 2027-01-01
  const step2 = await salarySvc.recordSalaryStructure(
    step1.session,
    {
      effectiveDate: '2026-08-01',
      changeType: 'promotion',
      reason: 'Promoted to Senior Line Operator',
      department: 'Production',
      jobTitle: 'Senior Line Operator',
      employmentCategory: 'Production-Line Staff',
      basicSalary: 4200,
      positionAllowance: 500,
      otherAllowances: [],
      bonuses: [],
      specialEarnings: [],
      deductions: [],
      ssnitInfo: {
        ssnitNumber: 'C123456789012',
        employeeContributionAmount: 231,
        employerContributionAmount: 546,
        tier3VoluntaryAmount: null,
        notes: '',
      },
      payeInfo: {
        tinNumber: 'P0011223344',
        declaredMonthlyPaye: 480,
        taxReliefAmount: null,
        notes: '',
      },
    },
    '2026-11-01'
  );

  const step3 = await salarySvc.recordSalaryStructure(
    step2.session,
    {
      effectiveDate: '2027-01-01',
      changeType: 'increment',
      reason: '2027 annual review',
      department: 'Production',
      jobTitle: 'Senior Line Operator',
      employmentCategory: 'Production-Line Staff',
      basicSalary: 4600,
      positionAllowance: 500,
      otherAllowances: [],
      bonuses: [],
      specialEarnings: [],
      deductions: [],
      ssnitInfo: {
        ssnitNumber: 'C123456789012',
        employeeContributionAmount: null,
        employerContributionAmount: null,
        tier3VoluntaryAmount: null,
        notes: '',
      },
      payeInfo: {
        tinNumber: 'P0011223344',
        declaredMonthlyPaye: null,
        taxReliefAmount: null,
        notes: '',
      },
    },
    '2026-11-01'
  );

  // Never overwrote historical records
  assert.equal(step3.session.vault.salaryHistory.length, 3);
  assert.equal(step3.session.vault.profile.jobTitle, 'Senior Line Operator');

  // Effective-date lookup as of 2026-11-01 returns August promotion, and schedules Jan 2027
  const resolvedNov = getEffectiveSalaryStructure(
    step3.session.vault.salaryHistory,
    '2026-11-01'
  );
  assert.equal(resolvedNov.active?.basicSalary, 4200);
  assert.equal(resolvedNov.upcoming.length, 1);
  assert.equal(resolvedNov.upcoming[0].basicSalary, 4600);

  // Month lookup for March 2026 still returns initial 3000 structure
  const marchStructure = getSalaryStructureForMonth(
    step3.session.vault.salaryHistory,
    '2026-03'
  );
  assert.equal(marchStructure?.basicSalary, 3000);

  // Raw encrypted vault does not leak salary amounts or job title
  const rawEncrypted = await db.getEncryptedVault(reg.session.accountId);
  assert.ok(rawEncrypted);
  assert.equal(JSON.stringify(rawEncrypted).includes('Senior Line Operator'), false);
  assert.equal(JSON.stringify(rawEncrypted).includes('4200'), false);
});

test('Payslip extractor validates files, parses offline PDF/text, and PayslipService saves verified history & comparisons', async () => {
  assert.equal(validatePayslipFileMeta('oct_2026.pdf', 'application/pdf', 1024), 'pdf');
  assert.equal(validatePayslipFileMeta('slip.JPG', 'image/jpeg', 2048), 'jpg');
  assert.equal(validatePayslipFileMeta('slip.png', 'image/png', 2048), 'png');
  assert.throws(() => validatePayslipFileMeta('virus.exe', 'application/octet-stream', 500));
  assert.throws(() => validatePayslipFileMeta('empty.pdf', 'application/pdf', 0));

  // Offline PDF stream extraction
  const syntheticPdf = `%PDF-1.4
1 0 obj << /Length 160 >>
stream
BT
/F1 12 Tf
(Employer: Accra Manufacturing Ltd) Tj
(November 2026) Tj
(Basic Salary: 4,200.00) Tj
(Position Allowance: 500.00) Tj
(Overtime Hours: 10) Tj
(Overtime Earnings: 300.00) Tj
(Gross Salary: 5,000.00) Tj
(SSNIT: 231.00) Tj
(PAYE: 480.00) Tj
(Net Salary: 4,289.00) Tj
ET
endstream
endobj`;
  const pdfBytes = new TextEncoder().encode(syntheticPdf).buffer;
  const extractedText = await extractTextFromPdfBuffer(pdfBytes);
  assert.ok(extractedText.includes('Basic Salary: 4,200.00'));

  const parsed = parsePayslipText(
    `Employer: Accra Manufacturing Ltd
November 2026
Basic Salary: GH₵4,200.00
Total Allowances: GH₵500.00
Performance Bonus: GH₵150.00
Overtime Hours: 10
Overtime Earnings: GH₵300.00
Gross Salary: GH₵5,150.00
SSNIT: GH₵231.00
PAYE: GH₵480.00
Other Deductions: GH₵40.00
Net Salary: GH₵4,399.00`,
    'offline-text'
  );

  assert.equal(parsed.payPeriodMonth, '2026-11');
  assert.equal(parsed.employerName, 'Accra Manufacturing Ltd');
  assert.equal(parsed.basicSalary, 4200);
  assert.equal(parsed.allowancesTotal, 500);
  assert.equal(parsed.bonusesTotal, 150);
  assert.equal(parsed.overtimeHours, 10);
  assert.equal(parsed.overtimeEarnings, 300);
  assert.equal(parsed.grossSalary, 5150);
  assert.equal(parsed.ssnitDeduction, 231);
  assert.equal(parsed.payeDeduction, 480);
  assert.equal(parsed.otherDeductions, 40);
  assert.equal(parsed.netSalary, 4399);

  // Save verified payslips (3 months) and verify comparison + trend calculations
  const driver = new MemoryStorageDriver();
  const db = new SalaryPilotDatabase(driver);
  const auth = new AuthService(db);
  const salarySvc = new SalaryService(db);
  const payslipSvc = new PayslipService(db);

  const reg = await auth.register({
    email: 'kojo.appiah@warehouse.com.gh',
    password: 'Password123',
    fullName: 'Kojo Appiah',
  });

  const salRes = await salarySvc.recordSalaryStructure(reg.session, {
    effectiveDate: '2026-08-01',
    changeType: 'initial',
    reason: 'Warehouse baseline',
    department: 'Warehouse',
    jobTitle: 'Issuing Officer',
    employmentCategory: 'Warehouse Issuing Officer',
    basicSalary: 4200,
    positionAllowance: 500,
    otherAllowances: [],
    bonuses: [],
    specialEarnings: [],
    deductions: [],
    ssnitInfo: {
      ssnitNumber: '',
      employeeContributionAmount: 231,
      employerContributionAmount: null,
      tier3VoluntaryAmount: null,
      notes: '',
    },
    payeInfo: {
      tinNumber: '',
      declaredMonthlyPaye: 480,
      taxReliefAmount: null,
      notes: '',
    },
  });

  // Reject impossible verified net > gross
  await assert.rejects(() =>
    payslipSvc.saveVerifiedPayslip(salRes.session, {
      fileName: 'bad.pdf',
      fileFormat: 'pdf',
      fileSizeBytes: 1000,
      previewDataUrl: null,
      extractedDraft: parsed,
      verifiedData: { ...parsed, grossSalary: 1000, netSalary: 1500 },
    })
  );

  // Save 3 historical verified payslips (Sep, Oct, Nov)
  const sepRes = await payslipSvc.saveVerifiedPayslip(salRes.session, {
    fileName: 'sep_2026.pdf',
    fileFormat: 'pdf',
    fileSizeBytes: 2048,
    previewDataUrl: null,
    extractedDraft: parsed,
    verifiedData: {
      ...parsed,
      payPeriodMonth: '2026-09',
      overtimeHours: 0,
      overtimeEarnings: 0,
      bonusesTotal: 0,
      grossSalary: 4700,
      otherDeductions: 0,
      netSalary: 3989,
    },
  });

  const octRes = await payslipSvc.saveVerifiedPayslip(sepRes.session, {
    fileName: 'oct_2026.pdf',
    fileFormat: 'pdf',
    fileSizeBytes: 2048,
    previewDataUrl: null,
    extractedDraft: parsed,
    verifiedData: {
      ...parsed,
      payPeriodMonth: '2026-10',
      overtimeHours: 5,
      overtimeEarnings: 150,
      bonusesTotal: 0,
      grossSalary: 4850,
      otherDeductions: 0,
      netSalary: 4139,
    },
  });

  const novRes = await payslipSvc.saveVerifiedPayslip(octRes.session, {
    fileName: 'nov_2026.pdf',
    fileFormat: 'pdf',
    fileSizeBytes: 2048,
    previewDataUrl: null,
    extractedDraft: parsed,
    verifiedData: parsed,
  });

  assert.equal(novRes.session.vault.payslips.length, 3);
  const novComparison = comparePayslipToStructure(
    novRes.saved,
    novRes.session.vault.salaryHistory
  );
  // Baseline net = 4700 - 231 - 480 = 3989; Nov actual net = 4399 -> +410 variance
  assert.equal(novComparison.netVariance, 410);

  const trends = buildMonthlyPayslipTrends(novRes.session.vault.payslips);
  assert.equal(trends.length, 3);
  assert.equal(trends[0].payPeriodMonth, '2026-09');
  assert.equal(trends[0].netChangeFromPrevious, null);
  assert.equal(trends[1].netChangeFromPrevious, 150);
  assert.equal(trends[2].netChangeFromPrevious, 260);
});
