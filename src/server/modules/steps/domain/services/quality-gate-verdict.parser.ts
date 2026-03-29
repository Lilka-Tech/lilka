export interface QualityGateVerdict {
  passed: boolean;
  feedback: string;
}

export function parseQualityVerdict(agentOutput: string): QualityGateVerdict {
  const jsonString = extractJson(agentOutput);
  if (!jsonString) {
    return { passed: false, feedback: 'Failed to parse quality gate response: no JSON found in agent output' };
  }

  try {
    const parsed = JSON.parse(jsonString);

    if (typeof parsed.passed !== 'boolean') {
      return { passed: false, feedback: 'Failed to parse quality gate response: "passed" field must be a boolean' };
    }

    if (typeof parsed.feedback !== 'string' || parsed.feedback.trim() === '') {
      return { passed: false, feedback: 'Failed to parse quality gate response: "feedback" field must be a non-empty string (empty)' };
    }

    return { passed: parsed.passed, feedback: parsed.feedback };
  } catch {
    return { passed: false, feedback: 'Failed to parse quality gate response: invalid JSON' };
  }
}

function extractJson(text: string): string | null {
  const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (fenceMatch) return fenceMatch[1].trim();

  const jsonMatch = text.match(/\{[\s\S]*"passed"[\s\S]*"feedback"[\s\S]*\}/);
  if (jsonMatch) return jsonMatch[0];

  if (text.trim().startsWith('{')) return text.trim();

  return null;
}
