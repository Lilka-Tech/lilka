import { composeHooks } from '@dotagents/sdk';
import guardDestructiveShell from './guard_destructive_shell';
import lilkaCommitGuard from './lilka_commit_guard';

export default composeHooks({
  name: 'strict_dev_guard',
  description: 'Combines global destructive shell protection with Lilka repository git safety rules.',
  event: 'tool_calling_before',
  tags: ['project', 'safety', 'composed'],
  onFailure: 'stop',
  hooks: [guardDestructiveShell, lilkaCommitGuard],
});
