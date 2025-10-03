import { describe, it, expect, beforeEach } from "vitest";
import { uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 2000;
const ERR_NFT_NOT_FOUND = 2001;
const ERR_INVALID_SPECIES = 2003;
const ERR_INVALID_LATITUDE = 2004;
const ERR_INVALID_LONGITUDE = 2005;
const ERR_INVALID_PLANTED_TIME = 2006;
const ERR_INVALID_HEALTH = 2007;
const ERR_RATE_LIMIT_EXCEEDED = 2008;
const ERR_ORACLE_NOT_VERIFIED = 2010;
const ERR_TREE_ALREADY_EXISTS = 2011;
const ERR_MAX_TREES_EXCEEDED = 2016;
const ERR_INVALID_CARBON_ESTIMATE = 2018;
const ERR_INVALID_LOCATION = 2019;
const ERR_INVALID_URI = 2015;

interface TreeMetadata {
  species: string;
  latitude: number;
  longitude: number;
  planted: number;
  health: number;
  status: boolean;
  carbonEstimate: number;
  location: string;
  owner: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class TreeNFTMock {
  state: {
    lastMintTime: number;
    nextTreeId: number;
    maxTrees: number;
    oracleContract: string | null;
    mintFee: number;
    lastTokenId: number;
    treeMetadata: Map<number, TreeMetadata>;
    treeUri: Map<number, string>;
    treeOwners: Map<number, string>;
  } = {
    lastMintTime: 0,
    nextTreeId: 0,
    maxTrees: 1000000,
    oracleContract: null,
    mintFee: 100,
    lastTokenId: 0,
    treeMetadata: new Map(),
    treeUri: new Map(),
    treeOwners: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      lastMintTime: 0,
      nextTreeId: 0,
      maxTrees: 1000000,
      oracleContract: null,
      mintFee: 100,
      lastTokenId: 0,
      treeMetadata: new Map(),
      treeUri: new Map(),
      treeOwners: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
  }

  setOracleContract(contractPrincipal: string): Result<boolean | number> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (this.state.oracleContract !== null) {
      return { ok: false, value: ERR_ORACLE_NOT_VERIFIED };
    }
    this.state.oracleContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setMintFee(newFee: number): Result<boolean | number> {
    if (!this.state.oracleContract) return { ok: false, value: ERR_ORACLE_NOT_VERIFIED };
    this.state.mintFee = newFee;
    return { ok: true, value: true };
  }

  mintTree(
    species: string,
    latitude: number,
    longitude: number,
    planted: number,
    carbonEstimate: number,
    location: string,
    uri: string
  ): Result<number> {
    if (this.state.nextTreeId >= this.state.maxTrees) return { ok: false, value: ERR_MAX_TREES_EXCEEDED };
    if (!species || species.length > 32) return { ok: false, value: ERR_INVALID_SPECIES };
    if (latitude < 0 || latitude > 90000000) return { ok: false, value: ERR_INVALID_LATITUDE };
    if (longitude < 0 || longitude > 180000000) return { ok: false, value: ERR_INVALID_LONGITUDE };
    if (planted > this.blockHeight) return { ok: false, value: ERR_INVALID_PLANTED_TIME };
    if (carbonEstimate <= 0) return { ok: false, value: ERR_INVALID_CARBON_ESTIMATE };
    if (!location || location.length > 64) return { ok: false, value: ERR_INVALID_LOCATION };
    if (uri.length > 256) return { ok: false, value: ERR_INVALID_URI };
    if (this.blockHeight <= this.state.lastMintTime + 1) return { ok: false, value: ERR_RATE_LIMIT_EXCEEDED };
    if (this.state.treeOwners.has(this.state.nextTreeId)) return { ok: false, value: ERR_TREE_ALREADY_EXISTS };
    if (!this.state.oracleContract) return { ok: false, value: ERR_ORACLE_NOT_VERIFIED };

    this.stxTransfers.push({ amount: this.state.mintFee, from: this.caller, to: this.state.oracleContract });

    const id = this.state.nextTreeId;
    const metadata: TreeMetadata = {
      species,
      latitude,
      longitude,
      planted,
      health: 100,
      status: true,
      carbonEstimate,
      location,
      owner: this.caller,
    };
    this.state.treeMetadata.set(id, metadata);
    this.state.treeUri.set(id, uri);
    this.state.treeOwners.set(id, this.caller);
    this.state.nextTreeId++;
    this.state.lastTokenId = id;
    this.state.lastMintTime = this.blockHeight;
    return { ok: true, value: id };
  }

  getTree(id: number): TreeMetadata | null {
    return this.state.treeMetadata.get(id) || null;
  }

  getOwner(id: number): string | null {
    return this.state.treeOwners.get(id) || null;
  }

  getLastTokenId(): Result<number> {
    return { ok: true, value: this.state.lastTokenId };
  }

  transfer(id: number, sender: string, recipient: string): Result<boolean | number> {
    if (this.caller !== sender) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (!this.state.treeOwners.has(id)) return { ok: false, value: ERR_NFT_NOT_FOUND };
    if (this.state.treeOwners.get(id) !== sender) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.treeOwners.set(id, recipient);
    const meta = this.state.treeMetadata.get(id);
    if (meta) {
      this.state.treeMetadata.set(id, { ...meta, owner: recipient });
    }
    return { ok: true, value: true };
  }

  updateHealth(id: number, newHealth: number): Result<boolean | number> {
    if (!this.state.oracleContract) return { ok: false, value: ERR_ORACLE_NOT_VERIFIED };
    if (this.caller !== this.state.oracleContract) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newHealth > 100) return { ok: false, value: ERR_INVALID_HEALTH };
    if (!this.state.treeMetadata.has(id)) return { ok: false, value: ERR_NFT_NOT_FOUND };
    const meta = this.state.treeMetadata.get(id)!;
    this.state.treeMetadata.set(id, { ...meta, health: newHealth });
    if (newHealth < 10) {
      this.state.treeOwners.delete(id);
      this.state.treeMetadata.set(id, { ...meta, status: false });
    }
    return { ok: true, value: true };
  }

  getTreeCount(): Result<number> {
    return { ok: true, value: this.state.nextTreeId };
  }

  checkTreeExistence(id: number): Result<boolean> {
    return { ok: true, value: this.state.treeMetadata.has(id) };
  }
}

describe("TreeNFT", () => {
  let contract: TreeNFTMock;

  beforeEach(() => {
    contract = new TreeNFTMock();
    contract.reset();
  });

  it("mints a tree successfully", () => {
    contract.setOracleContract("ST2TEST");
    contract.blockHeight = 2;
    const result = contract.mintTree(
      "Oak",
      40000000,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);

    const tree = contract.getTree(0);
    expect(tree?.species).toBe("Oak");
    expect(tree?.latitude).toBe(40000000);
    expect(tree?.longitude).toBe(75000000);
    expect(tree?.health).toBe(100);
    expect(tree?.carbonEstimate).toBe(200);
    expect(tree?.location).toBe("ForestA");
    expect(contract.stxTransfers).toEqual([{ amount: 100, from: "ST1TEST", to: "ST2TEST" }]);
  });

  it("rejects mint with duplicate id", () => {
    contract.setOracleContract("ST2TEST");
    contract.blockHeight = 2;
    contract.mintTree(
      "Oak",
      40000000,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    contract.state.nextTreeId--;
    contract.blockHeight = 4;
    const result = contract.mintTree(
      "Pine",
      41000000,
      76000000,
      0,
      300,
      "ForestB",
      "ipfs://uri2"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_TREE_ALREADY_EXISTS);
  });

  it("rejects mint without oracle contract", () => {
    contract.blockHeight = 2;
    const result = contract.mintTree(
      "Oak",
      40000000,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ORACLE_NOT_VERIFIED);
  });

  it("rejects invalid species", () => {
    contract.setOracleContract("ST2TEST");
    const longSpecies = "A".repeat(33);
    contract.blockHeight = 2;
    const result = contract.mintTree(
      longSpecies,
      40000000,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_SPECIES);
  });

  it("rejects invalid latitude", () => {
    contract.setOracleContract("ST2TEST");
    contract.blockHeight = 2;
    const result = contract.mintTree(
      "Oak",
      90000001,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LATITUDE);
  });

  it("transfers a tree successfully", () => {
    contract.setOracleContract("ST2TEST");
    contract.blockHeight = 2;
    contract.mintTree(
      "Oak",
      40000000,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    const result = contract.transfer(0, "ST1TEST", "ST3RECIP");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getOwner(0)).toBe("ST3RECIP");
  });

  it("rejects transfer by non-owner", () => {
    contract.setOracleContract("ST2TEST");
    contract.blockHeight = 2;
    contract.mintTree(
      "Oak",
      40000000,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    contract.caller = "ST4FAKE";
    const result = contract.transfer(0, "ST1TEST", "ST3RECIP");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("updates health successfully", () => {
    contract.setOracleContract("ST2TEST");
    contract.blockHeight = 2;
    contract.mintTree(
      "Oak",
      40000000,
      750000-bs://uri"
    );
    contract.caller = "ST2TEST";
    const result = contract.updateHealth(0, 80);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const tree = contract.getTree(0);
    expect(tree?.health).toBe(80);
  });

  it("rejects health update by non-oracle", () => {
    contract.setOracleContract("ST2TEST");
    contract.blockHeight = 2;
    contract.mintTree(
      "Oak",
      40000000,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    contract.caller = "ST5FAKE";
    const result = contract.updateHealth(0, 80);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("sets mint fee successfully", () => {
    contract.setOracleContract("ST2TEST");
    const result = contract.setMintFee(200);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.mintFee).toBe(200);
  });

  it("returns correct tree count", () => {
    contract.setOracleContract("ST2TEST");
    contract.blockHeight = 2;
    contract.mintTree(
      "Oak",
      40000000,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    contract.blockHeight = 4;
    contract.mintTree(
      "Pine",
      41000000,
      76000000,
      0,
      300,
      "ForestB",
      "ipfs://uri2"
    );
    const result = contract.getTreeCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("checks tree existence correctly", () => {
    contract.setOracleContract("ST2TEST");
    contract.blockHeight = 2;
    contract.mintTree(
      "Oak",
      40000000,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    const result = contract.checkTreeExistence(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const result2 = contract.checkTreeExistence(99);
    expect(result2.ok).toBe(true);
    expect(result2.value).toBe(false);
  });

  it("rejects mint with rate limit", () => {
    contract.setOracleContract("ST2TEST");
    contract.blockHeight = 2;
    contract.mintTree(
      "Oak",
      40000000,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    contract.blockHeight = 3;
    const result = contract.mintTree(
      "Pine",
      41000000,
      76000000,
      0,
      300,
      "ForestB",
      "ipfs://uri2"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_RATE_LIMIT_EXCEEDED);
  });

  it("rejects mint with max trees exceeded", () => {
    contract.setOracleContract("ST2TEST");
    contract.state.maxTrees = 1;
    contract.blockHeight = 2;
    contract.mintTree(
      "Oak",
      40000000,
      75000000,
      0,
      200,
      "ForestA",
      "ipfs://uri"
    );
    contract.blockHeight = 4;
    const result = contract.mintTree(
      "Pine",
      41000000,
      76000000,
      0,
      300,
      "ForestB",
      "ipfs://uri2"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_TREES_EXCEEDED);
  });

  it("sets oracle contract successfully", () => {
    const result = contract.setOracleContract("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.oracleContract).toBe("ST2TEST");
  });

  it("parses tree parameters with Clarity types", () => {
    const latitude = uintCV(40000000);
    const longitude = uintCV(75000000);
    expect(latitude.value).toEqual(BigInt(40000000));
    expect(longitude.value).toEqual(BigInt(75000000));
  });
});