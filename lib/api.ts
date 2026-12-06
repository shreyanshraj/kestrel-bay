// Shared plumbing for the route handlers: JSON in and out, zod validation, plain error messages.

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { getAsOf } from "./asOf";
import { addDays, type ISODate } from "./dates";
import { getDb, type AnyDb } from "./db/client";
import * as t from "./db/schema";
import { MissingSettingError } from "./settings";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Handler<C> = (req: Request, ctx: C) => Promise<unknown>;

/** Wrap a handler: returns its result as JSON, and turns errors into { error } with the right status. */
export function route<C>(fn: Handler<C>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    try {
      const out = await fn(req, ctx);
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (err) {
      if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
      if (err instanceof ZodError) {
        const error = err.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)).join("; ");
        return NextResponse.json({ error }, { status: 400 });
      }
      if (err instanceof RangeError) return NextResponse.json({ error: err.message }, { status: 400 });
      if (err instanceof MissingSettingError) return NextResponse.json({ error: err.message }, { status: 409 });
      console.error(err);
      return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
    }
  };
}

export async function readBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new HttpError(400, "The request body must be JSON");
  }
  return schema.parse(json);
}

/** The Monday screen shows what the database says: refresh it after any change. */
export function refreshScreen(): void {
  revalidatePath("/");
}

export function db(): AnyDb {
  return getDb();
}

export const idParam = z.coerce.number().int().positive();

// Path parameters. Next has already decoded them once; decoding again would turn a "%" into an error.
const pathText = z.string().trim().min(1, "missing").max(64, "too long");
/** Item codes, PO numbers and supplier codes are stored trimmed and uppercased. */
export const codeParam = pathText.transform((v) => v.toUpperCase());
/** Lot numbers are stored exactly as BlueTide wrote them (trimmed). */
export const lotParam = pathText;

/** Read one path parameter through its schema; a bad one is a 400 that names it. */
export function param<T extends z.ZodType>(schema: T, name: string, value: unknown): z.infer<T> {
  const r = schema.safeParse(value);
  if (!r.success) throw new HttpError(400, `${name}: ${r.error.issues[0]?.message ?? "not valid"}`);
  return r.data;
}

/** A date from today up to `maxDays` ahead (the app's "today" is AS_OF_DATE, never the clock). */
export function dateFromToday(maxDays = 365, { after = false } = {}) {
  return z.iso.date().superRefine((d, ctx) => {
    const asOf = getAsOf();
    if (after ? d <= asOf : d < asOf) ctx.addIssue({ code: "custom", message: `must be ${after ? "after" : "on or after"} ${asOf}` });
    if (d > addDays(asOf, maxDays)) ctx.addIssue({ code: "custom", message: `must be on or before ${addDays(asOf, maxDays)}` });
  });
}

/** An item the app shows (frozen; fresh fish is left out). Item codes are matched the way the loader stores them. */
export async function requireItem(database: AnyDb, rawCode: unknown) {
  const code = param(codeParam, "item", rawCode);
  const [item] = await database.select().from(t.items).where(and(eq(t.items.code, code), eq(t.items.isFresh, false)));
  if (!item) throw new HttpError(404, `No item ${code}`);
  return item;
}

export function asOf(): ISODate {
  return getAsOf();
}
