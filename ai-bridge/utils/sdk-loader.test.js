import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { isOpenClaudeAvailable } from './sdk-loader.js';

function setOccPath(t, value) {
    const previous = process.env.OCC_PATH;
    process.env.OCC_PATH = value;
    t.after(() => {
        if (previous === undefined) delete process.env.OCC_PATH;
        else process.env.OCC_PATH = previous;
    });
}

function temporaryDirectory(t) {
    const directory = mkdtempSync(join(tmpdir(), 'occ-path-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    return directory;
}

test('availability accepts a literal executable path with spaces and shell metacharacters', (t) => {
    const executable = join(temporaryDirectory(t), 'occ path;literal.exe');
    copyFileSync(process.execPath, executable);
    chmodSync(executable, 0o755);
    setOccPath(t, executable);

    assert.equal(isOpenClaudeAvailable(), true);
});

test('availability does not interpret OCC_PATH as a shell command', (t) => {
    const marker = join(temporaryDirectory(t), 'shell-executed');
    const previous = process.env.OCC_TEST_MARKER;
    process.env.OCC_TEST_MARKER = marker;
    t.after(() => {
        if (previous === undefined) delete process.env.OCC_TEST_MARKER;
        else process.env.OCC_TEST_MARKER = previous;
    });
    const separator = process.platform === 'win32' ? '&' : ';';
    const comment = process.platform === 'win32' ? 'rem' : '#';
    const payload = `"${process.execPath}" --version ${separator} "${process.execPath}" -e "require('node:fs').writeFileSync(process.env.OCC_TEST_MARKER, 'unexpected')" ${separator} ${comment}`;
    setOccPath(t, payload);

    const available = isOpenClaudeAvailable();
    assert.equal(existsSync(marker), false, 'the shell payload must never run');
    assert.equal(available, false);
});

test('availability returns false when the executable does not exist', (t) => {
    setOccPath(t, join(temporaryDirectory(t), 'missing-occ'));
    assert.equal(isOpenClaudeAvailable(), false);
});
