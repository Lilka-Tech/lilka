import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = () => readFileSync(join(process.cwd(), 'src/client/lilka/components/molecules/ProjectForm/ProjectForm.tsx'), 'utf-8');

describe('ProjectForm minimalist copy', () => {
  it('has no input placeholders left', () => {
    const code = source();
    expect(code).not.toContain('placeholder=');
  });

  it('has no descriptive "Opcional. ..." helper copy', () => {
    const code = source();
    expect(code).not.toContain('Opcional.');
  });

  it('keeps only validation error messages, not helper text, for localFolderPath', () => {
    const code = source();
    expect(code).toContain('errors.localFolderPath || submitError ? (');
    expect(code).not.toContain('Aceita ~/ para representar a pasta home.');
  });

  it('keeps only validation error messages, not helper text, for description', () => {
    const code = source();
    expect(code).toContain('errors.description ? (');
    expect(code).not.toContain('caracteres.');
  });

  it('still validates the required name field and surfaces the error via FormField', () => {
    const code = source();
    expect(code).toContain("uiText('components.enter.a.name.to.save.the.project.b8b36c')");
    expect(code).toContain('errorText={errors.name}');
  });

  it('still keeps labels for every field', () => {
    const code = source();
    expect(code).toContain("uiText('components.project.name.2d2fe8')");
    expect(code).toContain("uiText('components.local.folder.d596fa')");
    expect(code).toContain("uiText('projects.recording.retention.a1b2e0')");
    expect(code).toContain('<RecordingsTtlSelect');
    expect(code).toContain("uiText('components.description.469768')");
  });

  it('uses the native folder picker instead of the in-app folder browser', () => {
    const code = source();
    expect(code).toContain('pickNativeFolder');
    expect(code).not.toContain('FolderPickerDialog');
  });
});
