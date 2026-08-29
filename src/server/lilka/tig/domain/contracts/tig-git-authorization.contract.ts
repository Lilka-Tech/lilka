import type { GitMutationGrant } from '../services/git-mutation-grant.service';
import type { TigGitMutation } from '../enums/tig.enum';

export abstract class TigGitAuthorizationContract {
  abstract issue(input: { turnId: string; scopeId: string; userInstruction: string }): GitMutationGrant;
  abstract require(turnId: string, scopeId: string, operation: TigGitMutation, argv?: string[]): GitMutationGrant;
  abstract revoke(turnId: string, scopeId: string): void;
}
