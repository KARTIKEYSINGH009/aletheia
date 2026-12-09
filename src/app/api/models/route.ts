import { NextResponse } from 'next/server';
import { getModelsConfig } from '@/lib/llm';

export const dynamic = 'force-dynamic';

export async function GET() {
  const config = getModelsConfig();
  return NextResponse.json(config, {
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
