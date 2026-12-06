// Inputs to the engine: plain objects, shaped like the database rows (and like lib/clean's
// output, so tests can feed the cleaned CSVs straight in). No database access anywhere in
// lib/engine. Every quantity is in the item's own unit (cases, or pounds for LB items).

import type { Bucket, DemandFlag, FollowupStatus, ItemStatus, PoStatus, Uom } from "../enums";
import type { ISODate } from "../dates";
import type { Settings } from "../settings";

export type { Bucket, DemandFlag, ItemStatus, PoStatus, Uom };

export type EItem = {
  code: string;
  displayName: string;
  category: string;
  sellUom: Uom;
  lbPerCase: number | null;
  vendorCode: string;
  status: ItemStatus;
  isFresh: boolean;
};

export type ELot = {
  lotNo: string;
  itemCode: string;
  location: string;
  qty: number;
  expiryDate: ISODate | null;
  unitCost: number;
  bucket: Bucket;
};

export type ESale = {
  orderNo: string;
  itemCode: string;
  shipDate: ISODate;
  qty: number;
  demandFlag: DemandFlag;
};

export type EPo = {
  poNo: string;
  lineNo: number;
  vendorCode: string;
  itemCode: string;
  orderDate: ISODate;
  vendorExpectedDate: ISODate | null;
  /** Null when the line couldn't be converted to the item's unit (no case weight). */
  openQty: number | null;
  status: PoStatus;
  containerNo: string | null;
};

/** "I've handled this": an order Dana placed by phone, or from the order sheet. */
export type EManualOrder = {
  id: number;
  itemCode: string;
  /** Null when Dana didn't say how much: the item shows as handled, but nothing is counted as coming. */
  qty: number | null;
  eta: ISODate;
  /** The app's "today" when she recorded it; a BlueTide order placed on or after it is the real one. */
  placedOn: ISODate;
  /** Set when the loader retires it: the real order is in BlueTide, or the stock count already includes it. */
  clearedAt: unknown | null;
};

/** A big order Dana knows is coming. Treated as promised demand on its needed-by date. */
export type EExpectedOrder = {
  id: number;
  itemCode: string;
  qty: number;
  neededBy: ISODate;
  customer: string | null;
};

export type EFollowup = {
  poNo: string;
  status: FollowupStatus | null;
  etaOverride: ISODate | null;
};

export type ESnooze = { itemCode: string; until: ISODate };

export type EngineInput = {
  asOf: ISODate;
  settings: Settings;
  items: EItem[];
  lots: ELot[];
  sales: ESale[];
  poLines: EPo[];
  /** Quality-hold lots Dana has marked released. */
  releasedLots: string[];
  manualOrders: EManualOrder[];
  expectedOrders: EExpectedOrder[];
  followups: EFollowup[];
  snoozes: ESnooze[];
};
