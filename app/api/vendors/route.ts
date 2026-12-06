import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";

export async function GET() {
  try {
    const vendors = await prisma.vendor.findMany({ orderBy: { name: "asc" } });
    return NextResponse.json({ data: vendors });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not load vendors" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 200)
      return NextResponse.json(
        { error: "Vendor name must be between 1 and 200 characters" },
        { status: 400 },
      );
    const vendor = await prisma.vendor.create({ data: { name } });
    return NextResponse.json({ data: vendor }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not create vendor" },
      { status: 500 },
    );
  }
}
