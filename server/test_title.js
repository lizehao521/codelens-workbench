const { createDb } = require('./dist/repositories/db.js');
const { SessionRepository } = require('./dist/services/memory/session.repository.js');
const db = createDb('./data/codelens.db');
const sessions = new SessionRepository(db);
// Create a session with a custom title
const session = sessions.create({ provider: 'openai', model: 'gpt-4o-mini', title: 'My Custom Title' });
console.log('Created session with title:', session.title);
console.log('Session ID:', session.id);
// Add a user message
db.run('INSERT INTO messages (id, session_id, seq, role, content, tokens, is_summary, created_at) VALUES (?, ?, 1, "user", "Test message", 10, 0, ?)', ['test-msg-2', session.id, Date.now()]);
// Try to generate title - should not overwrite
sessions.generateTitleFromFirstMessage(session.id);
const updated = sessions.get(session.id);
console.log('Title after generation attempt:', updated.title);
