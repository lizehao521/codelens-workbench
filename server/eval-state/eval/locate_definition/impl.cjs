function locate_definition(code, symbol) {
  const lines = code.split('\n');
  
  // Patterns for various definition types in JS/TS
  // Order matters: more specific patterns first
  const patterns = [
    // function declarations: function name(...)
    /^\s*(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/,
    // class declarations: class name
    /^\s*(?:export\s+)?(?:abstract\s+)?class\s+(\w+)/,
    // const/let/var declarations: const name = ...
    /^\s*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=/,
    // const/let/var with destructuring: const { name } = ...
    /^\s*(?:export\s+)?(?:const|let|var)\s+\{\s*(\w+)\s*[,}]=/,
    // const/let/var array destructuring: const [name] = ...
    /^\s*(?:export\s+)?(?:const|let|var)\s+\[\s*(\w+)\s*[,\]]/,
    // TypeScript interface: interface name
    /^\s*(?:export\s+)?interface\s+(\w+)/,
    // TypeScript type alias: type name = ...
    /^\s*(?:export\s+)?type\s+(\w+)\s*=/,
    // TypeScript enum: enum name
    /^\s*(?:export\s+)?enum\s+(\w+)/,
    // TypeScript namespace: namespace name
    /^\s*(?:export\s+)?namespace\s+(\w+)/,
    // export default function/class: export default function name(...) or export default class name
    /^\s*export\s+default\s+(?:function|class)\s+(\w+)/,
    // export { name } from - re-export, not a definition
    // import statements are NOT definitions
  ];
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Skip comments and empty lines
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
      continue;
    }
    
    for (const pattern of patterns) {
      const match = line.match(pattern);
      if (match && match[1] === symbol) {
        // Found the definition, return 1-indexed line number
        return i + 1;
      }
    }
  }
  
  // Symbol not found
  return -1;
}

module.exports = { locate_definition: locate_definition };