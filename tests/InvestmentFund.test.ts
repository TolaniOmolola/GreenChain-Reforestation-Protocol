import { describe, it, expect, beforeEach } from "vitest";
import { Cl, ClarityType, uintCV, stringUtf8CV, listCV, tupleCV } from "@stacks/transactions";

interface Project {
  name: string;
  location: string;
  totalFunds: bigint;
  raisedFunds: bigint;
  co2Estimate: bigint;
  status: string;
  creator: string;
  createdAt: bigint;
  refundableUntil: bigint;
  treeCount: bigint;
}

interface Investment {
  amount: bigint;
  timestamp: bigint;
  refunded: boolean;
}

interface Milestone {
  description: string;
  percentage: bigint;
  released: boolean;
}

interface Result<T> {
  isOk: boolean;
  value: T;
}

const ERR_NOT_AUTHORIZED = 100;
const ERR_PROJECT_NOT_FOUND = 101;
const ERR_PROJECT_INACTIVE = 102;
const ERR_INVALID_AMOUNT = 103;
const ERR_INVALID_MILESTONE = 104;
const ERR_MILESTONE_ALREADY_RELEASED = 105;
const ERR_INSUFFICIENT_FUNDS = 106;
const ERR_REFUND_FAILED = 107;
const ERR_MAX_PROJECTS_EXCEEDED = 115;

class InvestmentFundMock {
  state: {
    nextProjectId: bigint;
    maxProjects: bigint;
    governanceContract: string | null;
    oracleContract: string | null;
    refundWindow: bigint;
    projects: Map<bigint, Project>;
    investments: Map<string, Investment>;
    milestones: Map<string, Milestone>;
    projectMilestoneCount: Map<bigint, bigint>;
  };
  blockHeight: bigint;
  caller: string;
  stxTransfers: Array<{ amount: bigint; from: string; to: string }>;

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextProjectId: 0n,
      maxProjects: 500n,
      governanceContract: null,
      oracleContract: null,
      refundWindow: 20160n,
      projects: new Map(),
      investments: new Map(),
      milestones: new Map(),
      projectMilestoneCount: new Map(),
    };
    this.blockHeight = 100n;
    this.caller = "ST1INVESTOR";
    this.stxTransfers = [];
  }

  get block() {
    return this.blockHeight;
  }

  set block(height: bigint) {
    this.blockHeight = height;
  }

  isGovernance(caller: string): boolean {
    return this.state.governanceContract === caller;
  }

  isOracle(caller: string): boolean {
    return this.state.oracleContract === caller;
  }

  setGovernance(newGov: string): Result<boolean> {
    if (this.state.governanceContract !== null) return { isOk: false, value: false };
    if (newGov === this.caller) return { isOk: false, value: false };
    this.state.governanceContract = newGov;
    return { isOk: true, value: true };
  }

  setOracle(newOracle: string): Result<boolean> {
    if (!this.isGovernance(this.caller)) return { isOk: false, value: false };
    this.state.oracleContract = newOracle;
    return { isOk: true, value: true };
  }

  setRefundWindow(blocks: bigint): Result<boolean> {
    if (!this.isGovernance(this.caller)) return { isOk: false, value: false };
    if (blocks <= 1440n) return { isOk: false, value: false };
    this.state.refundWindow = blocks;
    return { isOk: true, value: true };
  }

  createProject(
    name: string,
    location: string,
    totalFunds: bigint,
    co2Estimate: bigint,
    treeCount: bigint,
    milestones: Array<{ description: string; percentage: bigint }>
  ): Result<bigint> {
    const projectId = this.state.nextProjectId;
    if (projectId >= this.state.maxProjects) return { isOk: false, value: BigInt(ERR_MAX_PROJECTS_EXCEEDED) };

    if (name.length === 0 || name.length > 64) return { isOk: false, value: BigInt(ERR_INVALID_AMOUNT) };
    if (location.length === 0 || location.length > 100) return { isOk: false, value: BigInt(ERR_INVALID_AMOUNT) };
    if (totalFunds <= 0n) return { isOk: false, value: BigInt(ERR_INVALID_AMOUNT) };
    if (co2Estimate <= 0n) return { isOk: false, value: BigInt(ERR_INVALID_AMOUNT) };
    if (treeCount <= 0n) return { isOk: false, value: BigInt(ERR_INVALID_AMOUNT) };

    const totalPct = milestones.reduce((sum, m) => sum + m.percentage, 0n);
    if (totalPct !== 100n) return { isOk: false, value: BigInt(ERR_INVALID_MILESTONE) };

    const project: Project = {
      name,
      location,
      totalFunds,
      raisedFunds: 0n,
      co2Estimate,
      status: "active",
      creator: this.caller,
      createdAt: this.blockHeight,
      refundableUntil: this.blockHeight + this.state.refundWindow,
      treeCount,
    };

    this.state.projects.set(projectId, project);
    this.state.projectMilestoneCount.set(projectId, BigInt(milestones.length));
    milestones.forEach((m, i) => {
      const key = `${projectId}_${i}`;
      this.state.milestones.set(key, {
        description: m.description,
        percentage: m.percentage,
        released: false,
      });
    });

    this.state.nextProjectId += 1n;
    return { isOk: true, value: projectId };
  }

  invest(projectId: bigint, amount: bigint): Result<boolean> {
    const project = this.state.projects.get(projectId);
    if (!project) return { isOk: false, value: false };
    if (project.status !== "active") return { isOk: false, value: false };
    if (amount <= 0n) return { isOk: false, value: false };
    if (project.raisedFunds + amount > project.totalFunds) return { isOk: false, value: false };

    this.stxTransfers.push({ amount, from: this.caller, to: "contract" });
    project.raisedFunds += amount;

    const invKey = `${projectId}_${this.caller}`;
    const existing = this.state.investments.get(invKey) || { amount: 0n, timestamp: 0n, refunded: false };
    this.state.investments.set(invKey, {
      amount: existing.amount + amount,
      timestamp: this.blockHeight,
      refunded: false,
    });

    return { isOk: true, value: true };
  }

  releaseMilestone(projectId: bigint, milestoneId: bigint): Result<bigint> {
    if (!this.isOracle(this.caller)) return { isOk: false, value: 0n };

    const project = this.state.projects.get(projectId);
    if (!project) return { isOk: false, value: 0n };

    const key = `${projectId}_${milestoneId}`;
    const milestone = this.state.milestones.get(key);
    if (!milestone || milestone.released) return { isOk: false, value: 0n };

    const releaseAmount = (project.raisedFunds * milestone.percentage) / 100n;
    this.stxTransfers.push({ amount: releaseAmount, from: "contract", to: project.creator });
    milestone.released = true;
    this.state.milestones.set(key, milestone);

    return { isOk: true, value: releaseAmount };
  }

  refundInvestment(projectId: bigint): Result<boolean> {
    const project = this.state.projects.get(projectId);
    if (!project) return { isOk: false, value: false };

    const invKey = `${projectId}_${this.caller}`;
    const investment = this.state.investments.get(invKey);
    if (!investment || investment.refunded || investment.amount === 0n) return { isOk: false, value: false };
    if (this.blockHeight >= project.refundableUntil) return { isOk: false, value: false };

    this.stxTransfers.push({ amount: investment.amount, from: "contract", to: this.caller });
    investment.refunded = true;
    project.raisedFunds -= investment.amount;
    this.state.investments.set(invKey, investment);

    return { isOk: true, value: true };
  }

  completeProject(projectId: bigint): Result<boolean> {
    if (!this.isGovernance(this.caller)) return { isOk: false, value: false };
    const project = this.state.projects.get(projectId);
    if (!project) return { isOk: false, value: false };
    if (project.raisedFunds < project.totalFunds) return { isOk: false, value: false };

    project.status = "completed";
    return { isOk: true, value: true };
  }

  failProject(projectId: bigint): Result<boolean> {
    if (!this.isOracle(this.caller)) return { isOk: false, value: false };
    const project = this.state.projects.get(projectId);
    if (!project) return { isOk: false, value: false };

    project.status = "failed";
    return { isOk: true, value: true };
  }

  getProject(projectId: bigint): Project | null {
    return this.state.projects.get(projectId) || null;
  }

  getInvestment(projectId: bigint, investor: string): Investment | null {
    return this.state.investments.get(`${projectId}_${investor}`) || null;
  }

  getMilestone(projectId: bigint, milestoneId: bigint): Milestone | null {
    return this.state.milestones.get(`${projectId}_${milestoneId}`) || null;
  }
}

describe("InvestmentFund", () => {
  let fund: InvestmentFundMock;
  let admin: string;
  let gov: string;
  let oracle: string;
  let investor1: string;
  let investor2: string;
  let planter: string;

  beforeEach(() => {
    fund = new InvestmentFundMock();
    fund.reset();
    admin = "STADMIN";
    gov = "ST1GOV";
    oracle = "ST1ORACLE";
    investor1 = "ST1INVESTOR";
    investor2 = "ST2INVESTOR";
    planter = "ST1PLANTER";
    fund.caller = admin;
    fund.setGovernance(gov);
    fund.caller = gov;
    fund.setOracle(oracle);
  });

  it("sets governance successfully", () => {
    fund.state.governanceContract = null;
    fund.caller = admin;
    const result = fund.setGovernance(gov);
    expect(result.isOk).toBe(true);
  });

  it("rejects governance set twice", () => {
    fund.state.governanceContract = null;
    fund.caller = admin;
    fund.setGovernance(gov);
    const result = fund.setGovernance("ST2GOV");
    expect(result.isOk).toBe(false);
  });

  it("sets oracle by governance", () => {
    fund.state.oracleContract = null;
    fund.caller = gov;
    const result = fund.setOracle(oracle);
    expect(result.isOk).toBe(true);
  });

  it("rejects oracle set by non-governance", () => {
    fund.caller = investor1;
    const result = fund.setOracle(oracle);
    expect(result.isOk).toBe(false);
  });

  it("creates a project with valid milestones", () => {
    fund.caller = planter;
    const milestones = [
      { description: "Land preparation", percentage: 30n },
      { description: "Planting", percentage: 50n },
      { description: "Monitoring", percentage: 20n },
    ];
    const result = fund.createProject(
      "Amazon Regen",
      "Brazil, Amazonas",
      1000000n,
      50000n,
      10000n,
      milestones
    );
    expect(result.isOk).toBe(true);
    expect(result.value).toBe(0n);

    const project = fund.getProject(0n);
    expect(project?.name).toBe("Amazon Regen");
    expect(project?.totalFunds).toBe(1000000n);
    expect(project?.status).toBe("active");
    expect(project?.creator).toBe(planter);
  });

  it("rejects project with invalid name length", () => {
    fund.caller = planter;
    const longName = "A".repeat(65);
    const result = fund.createProject(
      longName,
      "Valid",
      1000n,
      100n,
      10n,
      [{ description: "Test", percentage: 100n }]
    );
    expect(result.isOk).toBe(false);
  });

  it("rejects milestones not summing to 100%", () => {
    fund.caller = planter;
    const result = fund.createProject(
      "Test",
      "Loc",
      1000n,
      100n,
      10n,
      [
        { description: "A", percentage: 40n },
        { description: "B", percentage: 50n },
      ]
    );
    expect(result.isOk).toBe(false);
    expect(result.value).toBe(BigInt(ERR_INVALID_MILESTONE));
  });

  it("allows investment in active project", () => {
    fund.caller = planter;
    fund.createProject("Proj", "Loc", 5000n, 100n, 50n, [{ description: "All", percentage: 100n }]);
    fund.caller = investor1;
    const result = fund.invest(0n, 2000n);
    expect(result.isOk).toBe(true);

    const project = fund.getProject(0n);
    expect(project?.raisedFunds).toBe(2000n);

    const inv = fund.getInvestment(0n, investor1);
    expect(inv?.amount).toBe(2000n);
  });

  it("rejects over-investment", () => {
    fund.caller = planter;
    fund.createProject("Proj", "Loc", 3000n, 100n, 30n, [{ description: "All", percentage: 100n }]);
    fund.caller = investor1;
    fund.invest(0n, 2500n);
    const result = fund.invest(0n, 1000n);
    expect(result.isOk).toBe(false);
  });

  it("allows multiple investments", () => {
    fund.caller = planter;
    fund.createProject("Proj", "Loc", 10000n, 200n, 100n, [{ description: "All", percentage: 100n }]);
    fund.caller = investor1;
    fund.invest(0n, 3000n);
    fund.caller = investor2;
    fund.invest(0n, 4000n);

    const project = fund.getProject(0n);
    expect(project?.raisedFunds).toBe(7000n);
  });

  it("releases milestone by oracle", () => {
    fund.caller = planter;
    fund.createProject("Proj", "Loc", 10000n, 200n, 100n, [
      { description: "Plant", percentage: 60n },
      { description: "Monitor", percentage: 40n },
    ]);
    fund.caller = investor1;
    fund.invest(0n, 10000n);
    fund.caller = oracle;
    const result = fund.releaseMilestone(0n, 0n);
    expect(result.isOk).toBe(true);
    expect(result.value).toBe(6000n);

    const milestone = fund.getMilestone(0n, 0n);
    expect(milestone?.released).toBe(true);
  });

  it("rejects milestone release by non-oracle", () => {
    fund.caller = planter;
    fund.createProject("Proj", "Loc", 1000n, 100n, 10n, [{ description: "All", percentage: 100n }]);
    fund.caller = investor1;
    fund.invest(0n, 1000n);
    fund.caller = investor1;
    const result = fund.releaseMilestone(0n, 0n);
    expect(result.isOk).toBe(false);
  });

  it("allows refund within window", () => {
    fund.caller = planter;
    fund.createProject("Proj", "Loc", 5000n, 100n, 50n, [{ description: "All", percentage: 100n }]);
    fund.caller = investor1;
    fund.invest(0n, 2000n);
    fund.block = fund.block + 1000n;
    const result = fund.refundInvestment(0n);
    expect(result.isOk).toBe(true);

    const inv = fund.getInvestment(0n, investor1);
    expect(inv?.refunded).toBe(true);
  });

  it("rejects refund after window", () => {
    fund.caller = planter;
    fund.createProject("Proj", "Loc", 5000n, 100n, 50n, [{ description: "All", percentage: 100n }]);
    fund.caller = investor1;
    fund.invest(0n, 2000n);
    fund.block = fund.block + 30000n;
    const result = fund.refundInvestment(0n);
    expect(result.isOk).toBe(false);
  });

  it("completes fully funded project", () => {
    fund.caller = planter;
    fund.createProject("Proj", "Loc", 5000n, 100n, 50n, [{ description: "All", percentage: 100n }]);
    fund.caller = investor1;
    fund.invest(0n, 5000n);
    fund.caller = gov;
    const result = fund.completeProject(0n);
    expect(result.isOk).toBe(true);

    const project = fund.getProject(0n);
    expect(project?.status).toBe("completed");
  });

  it("rejects complete underfunded project", () => {
    fund.caller = planter;
    fund.createProject("Proj", "Loc", 5000n, 100n, 50n, [{ description: "All", percentage: 100n }]);
    fund.caller = investor1;
    fund.invest(0n, 3000n);
    fund.caller = gov;
    const result = fund.completeProject(0n);
    expect(result.isOk).toBe(false);
  });

  it("fails project by oracle", () => {
    fund.caller = planter;
    fund.createProject("Proj", "Loc", 5000n, 100n, 50n, [{ description: "All", percentage: 100n }]);
    fund.caller = oracle;
    const result = fund.failProject(0n);
    expect(result.isOk).toBe(true);

    const project = fund.getProject(0n);
    expect(project?.status).toBe("failed");
  });

  it("tracks STX transfers correctly", () => {
    fund.caller = planter;
    fund.createProject("Proj", "Loc", 10000n, 200n, 100n, [{ description: "All", percentage: 100n }]);
    fund.caller = investor1;
    fund.invest(0n, 4000n);
    fund.caller = investor2;
    fund.invest(0n, 6000n);
    fund.caller = oracle;
    fund.releaseMilestone(0n, 0n);

    expect(fund.stxTransfers).toContainEqual({ amount: 4000n, from: investor1, to: "contract" });
    expect(fund.stxTransfers).toContainEqual({ amount: 6000n, from: investor2, to: "contract" });
    expect(fund.stxTransfers).toContainEqual({ amount: 10000n, from: "contract", to: planter });
  });
});