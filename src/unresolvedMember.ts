export type Kind = 'method' | 'field';

const identifier = '[$_\\p{ID_Start}][$_\\p{ID_Continue}]*';
const messageName = new RegExp(`\\bThe (?:method|field)\\s+(${identifier})`, 'iu');
const rangeName = new RegExp(`^(${identifier})(?:\\s*\\(|$)`, 'u');

export function unresolvedMember(code: unknown, message: string, text: () => string) {
    const value = typeof code === 'object' && code && 'value' in code ? code.value : code;
    const id = String(value);
    const kind: Kind = id === '67108964' ? 'method' : 'field';
    if (kind === 'field' && id !== '33554502' && id !== '570425394') return;

    const name = messageName.exec(message)?.[1] ?? rangeName.exec(text().trim())?.[1];
    return name ? { name, kind } : undefined;
}
