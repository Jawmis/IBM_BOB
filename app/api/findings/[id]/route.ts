import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    if (typeof body.resolved !== "boolean") {
      return NextResponse.json(
        { error: "resolved must be a boolean" },
        { status: 400 },
      );
    }
    const finding = await prisma.auditFinding.update({
      where: { id },
      data: { resolved: body.resolved },
    });
    return NextResponse.json({ data: finding });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not update finding" },
      { status: 500 },
    );
  }
}
