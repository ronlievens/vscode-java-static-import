const unresolvedMemberCodes = new Set([
    '67108964',
    '33554502',
    '570425394',
]);

const identifier = '[$_\\p{ID_Start}][$_\\p{ID_Continue}]*';

export function getUnresolvedMemberName(
    code: unknown,
    message: string,
    rangeText: string,
): string | undefined {
    const codeValue = getDiagnosticCodeValue(code);
    if (!codeValue || !unresolvedMemberCodes.has(codeValue)) {
        return undefined;
    }

    const memberMatch = message.match(new RegExp(`\\bThe (?:method|field)\\s+(${identifier})`, 'iu'));
    if (memberMatch) {
        return memberMatch[1];
    }

    const invocationMatch = rangeText.trim().match(new RegExp(`^(${identifier})\\s*\\(`, 'u'));
    if (invocationMatch) {
        return invocationMatch[1];
    }

    const rangeMatches = [...rangeText.matchAll(new RegExp(identifier, 'gu'))];
    return rangeMatches.at(-1)?.[0];
}

function getDiagnosticCodeValue(code: unknown): string | undefined {
    if (typeof code === 'string' || typeof code === 'number') {
        return String(code);
    }
    if (typeof code === 'object' && code !== null && 'value' in code) {
        const value = code.value;
        if (typeof value === 'string' || typeof value === 'number') {
            return String(value);
        }
    }
    return undefined;
}
