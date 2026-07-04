import { describe, expect, it } from 'bun:test';
import {
  buildTranscriptionError,
  formatTranscriptionPrerequisiteHint,
  inferMissingTranscriptionDependencies,
} from '@/server/lilka/tools/domain/services/transcription-prerequisites';

describe('transcription prerequisites', () => {
  it('inclui comandos de instalação no hint', () => {
    const hint = formatTranscriptionPrerequisiteHint(['ffmpeg', 'whisper']);

    expect(hint).toContain('run_shell');
    expect(hint).toContain('brew install ffmpeg');
    expect(hint).toContain('pipx install openai-whisper');
  });

  it('infere ffmpeg ausente a partir de ENOENT', () => {
    const missing = inferMissingTranscriptionDependencies(Object.assign(new Error('spawn ffmpeg ENOENT'), { code: 'ENOENT' }), 'ffmpeg');

    expect(missing).toEqual(['ffmpeg']);
  });

  it('monta erro orientando instalação e retry', () => {
    const error = buildTranscriptionError({
      step: 'running whisper',
      error: Object.assign(new Error('spawn whisper ENOENT'), { code: 'ENOENT' }),
      command: 'whisper',
    });

    expect(error.message).toContain('Transcription failed during running whisper');
    expect(error.message).toContain('run_shell');
    expect(error.message).toContain('pipx install openai-whisper');
  });
});
