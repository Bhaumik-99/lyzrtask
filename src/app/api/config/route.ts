import { NextResponse } from 'next/server';
import { getLlmRuntimeConfig, setRuntimeLlmOverride } from '@/lib/agents/llm';
import { listAllAgentRuns } from '@/lib/db';
import { ensureSeeded } from '@/lib/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  await ensureSeeded();
  return NextResponse.json({
    config: getLlmRuntimeConfig(),
    recentRuns: listAllAgentRuns(25),
  });
}

export async function POST(req: Request) {
  await ensureSeeded();
  const body = (await req.json()) as {
    provider: 'none' | 'groq' | 'anthropic' | 'openai' | 'gemini';
    apiKey?: string;
    modelId?: string;
  };

  if (body.provider === 'none') {
    setRuntimeLlmOverride(null);
  } else {
    if (!body.apiKey || body.apiKey.trim().length < 8) {
      return NextResponse.json({ error: 'Valid API key is required for Live LLM mode.' }, { status: 400 });
    }
    const defaultModel =
      body.provider === 'groq'
        ? 'openai/gpt-oss-120b'
        : body.provider === 'anthropic'
          ? 'claude-sonnet-4-20250514'
          : body.provider === 'openai'
            ? 'gpt-4o'
            : 'gemini-2.5-flash';
    setRuntimeLlmOverride({
      provider: body.provider,
      apiKey: body.apiKey.trim(),
      modelId: (body.modelId || defaultModel).trim(),
    });
  }

  return NextResponse.json({ config: getLlmRuntimeConfig() });
}
