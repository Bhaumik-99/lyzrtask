import type { LlmRuntimeConfig, ToolCallTrace } from '@/lib/types';

export interface AgentToolDef {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required?: string[];
  };
}

type LlmProviderName = 'none' | 'groq' | 'anthropic' | 'openai' | 'gemini';

interface RuntimeOverride {
  provider: LlmProviderName;
  apiKey: string;
  modelId: string;
}

let runtimeOverride: RuntimeOverride | null = null;

export function setRuntimeLlmOverride(override: RuntimeOverride | null): void {
  if (!override || override.provider === 'none') {
    runtimeOverride = null;
    return;
  }
  runtimeOverride = override;
}

export function getResolvedLlmCredentials(): {
  provider: LlmProviderName;
  apiKey: string;
  modelId: string;
  source: 'env' | 'runtime_override' | 'none';
} {
  if (runtimeOverride && runtimeOverride.provider !== 'none' && runtimeOverride.apiKey) {
    return {
      provider: runtimeOverride.provider,
      apiKey: runtimeOverride.apiKey,
      modelId: runtimeOverride.modelId,
      source: 'runtime_override',
    };
  }

  const preferred = (process.env.LLM_PROVIDER || '').toLowerCase().trim();

  if ((preferred === 'groq' || !preferred) && process.env.GROQ_API_KEY) {
    return {
      provider: 'groq',
      apiKey: process.env.GROQ_API_KEY,
      modelId: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
      source: 'env',
    };
  }
  if ((preferred === 'anthropic' || !preferred) && process.env.ANTHROPIC_API_KEY) {
    return {
      provider: 'anthropic',
      apiKey: process.env.ANTHROPIC_API_KEY,
      modelId: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
      source: 'env',
    };
  }
  if ((preferred === 'openai' || !preferred) && process.env.OPENAI_API_KEY) {
    return {
      provider: 'openai',
      apiKey: process.env.OPENAI_API_KEY,
      modelId: process.env.OPENAI_MODEL || 'gpt-4o',
      source: 'env',
    };
  }
  if ((preferred === 'gemini' || !preferred) && process.env.GEMINI_API_KEY) {
    return {
      provider: 'gemini',
      apiKey: process.env.GEMINI_API_KEY,
      modelId: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      source: 'env',
    };
  }

  return {
    provider: 'none',
    apiKey: '',
    modelId: 'deterministic-rules-v2026.2',
    source: 'none',
  };
}

export function getLlmRuntimeConfig(): LlmRuntimeConfig {
  const creds = getResolvedLlmCredentials();
  return {
    provider: creds.provider,
    modelId: creds.modelId,
    hasApiKey: Boolean(creds.apiKey),
    source: creds.source,
  };
}

export async function runLlmToolLoop(params: {
  systemPrompt: string;
  userPrompt: string;
  tools: AgentToolDef[];
  executeTool: (name: string, input: Record<string, unknown>) => Promise<unknown>;
  maxSteps?: number;
}): Promise<{
  finalText: string;
  toolCalls: ToolCallTrace[];
  totalTokens: number;
}> {
  const creds = getResolvedLlmCredentials();
  if (creds.provider === 'none' || !creds.apiKey) {
    throw new Error('No LLM API key configured');
  }

  const maxSteps = params.maxSteps ?? 4;
  const toolCalls: ToolCallTrace[] = [];
  let totalTokens = 0;

  if (creds.provider === 'openai' || creds.provider === 'groq') {
    const endpoint =
      creds.provider === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
    const providerLabel = creds.provider === 'groq' ? 'Groq' : 'OpenAI';
    const messages: Array<Record<string, unknown>> = [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: params.userPrompt },
    ];
    const openAiTools = params.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));

    let activeModel = creds.modelId;

    for (let step = 0; step < maxSteps; step++) {
      const requestBody: Record<string, unknown> = {
        model: activeModel,
        messages,
        tools: openAiTools,
        tool_choice: 'auto',
        temperature: 0.1,
        max_completion_tokens: 450,
      };
      if (creds.provider === 'groq' && activeModel.startsWith('openai/gpt-oss-')) {
        requestBody.reasoning_effort = 'low';
      }

      let resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${creds.apiKey}`,
        },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify(requestBody),
      });

      // On Groq free-tier 429 TPM limit, switch seamlessly to alternate Groq tool-calling model bucket
      if (creds.provider === 'groq' && resp.status === 429) {
        const altModel =
          activeModel === 'openai/gpt-oss-120b' ? 'openai/gpt-oss-20b' : 'qwen/qwen3.8-27b';
        activeModel = altModel;
        requestBody.model = altModel;
        if (!altModel.startsWith('openai/gpt-oss-')) {
          delete requestBody.reasoning_effort;
        }
        resp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${creds.apiKey}`,
          },
          signal: AbortSignal.timeout(25000),
          body: JSON.stringify(requestBody),
        });
      }

      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`${providerLabel} API error ${resp.status}: ${errText.slice(0, 200)}`);
      }
      const data = (await resp.json()) as {
        usage?: { total_tokens?: number };
        choices?: Array<{
          message: {
            content?: string | null;
            tool_calls?: Array<{
              id: string;
              function: { name: string; arguments: string };
            }>;
          };
        }>;
      };
      totalTokens += data.usage?.total_tokens ?? 0;
      const msg = data.choices?.[0]?.message;
      if (!msg) break;

      if (!msg.tool_calls || msg.tool_calls.length === 0) {
        return { finalText: msg.content || '', toolCalls, totalTokens };
      }

      messages.push({ role: 'assistant', content: msg.content ?? null, tool_calls: msg.tool_calls });

      for (const tc of msg.tool_calls) {
        const t0 = Date.now();
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(tc.function.arguments || '{}');
        } catch {
          parsedArgs = {};
        }
        try {
          const output = await params.executeTool(tc.function.name, parsedArgs);
          toolCalls.push({
            id: tc.id,
            toolName: tc.function.name,
            input: parsedArgs,
            output,
            durationMs: Date.now() - t0,
            status: 'OK',
          });
          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify(output).slice(0, 3200),
          });
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          toolCalls.push({
            id: tc.id,
            toolName: tc.function.name,
            input: parsedArgs,
            output: { error: errMsg },
            durationMs: Date.now() - t0,
            status: 'ERROR',
          });
          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify({ error: errMsg }),
          });
        }
      }
    }
    return { finalText: 'Tool loop reached max steps.', toolCalls, totalTokens };
  }

  if (creds.provider === 'anthropic') {
    const messages: Array<Record<string, unknown>> = [{ role: 'user', content: params.userPrompt }];
    const anthropicTools = params.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters,
    }));

    for (let step = 0; step < maxSteps; step++) {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': creds.apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
          model: creds.modelId,
          max_tokens: 1500,
          temperature: 0.1,
          system: params.systemPrompt,
          tools: anthropicTools,
          messages,
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`Anthropic API error ${resp.status}: ${errText.slice(0, 200)}`);
      }
      const data = (await resp.json()) as {
        usage?: { input_tokens?: number; output_tokens?: number };
        content: Array<{
          type: string;
          text?: string;
          id?: string;
          name?: string;
          input?: Record<string, unknown>;
        }>;
      };
      totalTokens += (data.usage?.input_tokens ?? 0) + (data.usage?.output_tokens ?? 0);

      const toolUses = data.content.filter((b) => b.type === 'tool_use');
      const textParts = data.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text || '')
        .join('\n')
        .trim();

      if (toolUses.length === 0) {
        return { finalText: textParts, toolCalls, totalTokens };
      }

      messages.push({ role: 'assistant', content: data.content });
      const toolResults: Array<Record<string, unknown>> = [];

      for (const tu of toolUses) {
        const t0 = Date.now();
        const name = tu.name || 'unknown';
        const input = tu.input || {};
        try {
          const output = await params.executeTool(name, input);
          toolCalls.push({
            id: tu.id || `tc-${step}`,
            toolName: name,
            input,
            output,
            durationMs: Date.now() - t0,
            status: 'OK',
          });
          toolResults.push({
            type: 'tool_result',
            tool_use_id: tu.id,
            content: JSON.stringify(output).slice(0, 12000),
          });
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          toolCalls.push({
            id: tu.id || `tc-${step}`,
            toolName: name,
            input,
            output: { error: errMsg },
            durationMs: Date.now() - t0,
            status: 'ERROR',
          });
          toolResults.push({
            type: 'tool_result',
            tool_use_id: tu.id,
            content: JSON.stringify({ error: errMsg }),
            is_error: true,
          });
        }
      }
      messages.push({ role: 'user', content: toolResults });
    }
    return { finalText: 'Tool loop reached max steps.', toolCalls, totalTokens };
  }

  // Google Gemini REST API with function calling
  const contents: Array<Record<string, unknown>> = [
    { role: 'user', parts: [{ text: params.userPrompt }] },
  ];
  const geminiTools = [
    {
      functionDeclarations: params.tools.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      })),
    },
  ];

  for (let step = 0; step < maxSteps; step++) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      creds.modelId
    )}:generateContent?key=${encodeURIComponent(creds.apiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents,
        tools: geminiTools,
        generationConfig: { temperature: 0.1 },
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Gemini API error ${resp.status}: ${errText.slice(0, 200)}`);
    }
    const data = (await resp.json()) as {
      usageMetadata?: { totalTokenCount?: number };
      candidates?: Array<{
        content: {
          role: string;
          parts: Array<{
            text?: string;
            functionCall?: { name: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    };
    totalTokens += data.usageMetadata?.totalTokenCount ?? 0;
    const modelContent = data.candidates?.[0]?.content;
    if (!modelContent) break;

    const fnCalls = modelContent.parts.filter((p) => p.functionCall);
    const textParts = modelContent.parts
      .filter((p) => p.text)
      .map((p) => p.text || '')
      .join('\n')
      .trim();

    if (fnCalls.length === 0) {
      return { finalText: textParts, toolCalls, totalTokens };
    }

    contents.push(modelContent);
    const responseParts: Array<Record<string, unknown>> = [];

    for (let i = 0; i < fnCalls.length; i++) {
      const fc = fnCalls[i].functionCall!;
      const t0 = Date.now();
      const input = fc.args || {};
      try {
        const output = await params.executeTool(fc.name, input);
        toolCalls.push({
          id: `gem-${step}-${i}`,
          toolName: fc.name,
          input,
          output,
          durationMs: Date.now() - t0,
          status: 'OK',
        });
        responseParts.push({
          functionResponse: {
            name: fc.name,
            response: { result: output },
          },
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        toolCalls.push({
          id: `gem-${step}-${i}`,
          toolName: fc.name,
          input,
          output: { error: errMsg },
          durationMs: Date.now() - t0,
          status: 'ERROR',
        });
        responseParts.push({
          functionResponse: {
            name: fc.name,
            response: { error: errMsg },
          },
        });
      }
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  return { finalText: 'Tool loop reached max steps.', toolCalls, totalTokens };
}
