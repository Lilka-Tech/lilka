"""Verify exported native delegation evidence without calling providers or mutating the DB."""
import argparse
import json
import pathlib
import re


def body(message):
    value = message.get('content', '')
    return value if isinstance(value, str) else ''.join(p.get('text', '') for p in value if p.get('type') == 'text')


def objects(value, depth=0):
    if depth > 15:
        return
    if isinstance(value, str):
        try:
            yield from objects(json.loads(value), depth + 1)
        except (ValueError, TypeError):
            pass
    elif isinstance(value, list):
        for item in value:
            yield from objects(item, depth + 1)
    elif isinstance(value, dict):
        yield value
        for item in value.values():
            yield from objects(item, depth + 1)


def tool_name(part):
    for value in (part.get('toolName', ''), *[o.get('name', o.get('toolName', '')) for o in objects(part.get('input'))]):
        match = re.search(r'(spawn_subagent_team|spawn_subagent|message_subagent|inspect_subagent_delivery)$', str(value))
        if match:
            return match[1]
    return None


def verify_leader_teams(folder, manifest, evidence, baseline, selected_cases=None):
    selected_cases = selected_cases or ['cursor/single', 'cursor/team', 'kiro/single', 'kiro/team']
    expected_descendants = sum(1 if item.endswith('/single') else 3 for item in selected_cases)
    conversations = {c['id']: c for c in evidence['conversations']}
    runs = {r['id']: r for r in evidence['runs']}
    failures, scenarios = [], []
    def check(condition, reason):
        if not condition:
            failures.append(reason)
    def messages(chat_id):
        return [m for m in evidence['messages'] if m['conversationId'] == chat_id]
    def parts(chat_id):
        return [p for m in messages(chat_id) for p in m.get('streamParts') or []]
    def calls(chat_id):
        return {p['toolCallId']: tool_name(p) for p in parts(chat_id) if p.get('type') == 'tool-call' and p.get('toolCallId') and not p['toolCallId'].startswith('delivery:') and tool_name(p)}
    def outgoing(chat_id):
        return [o['conversationMessage'] for p in parts(chat_id) if p.get('type') == 'tool-result' for o in objects(p.get('output')) if isinstance(o.get('conversationMessage'), dict)]
    def verify_exchange(source, target, marker, exact=True):
        label = f'{source["title"]}->{target["title"]}/{marker}'
        incoming = [m for m in messages(target['id']) if m['role'] == 'user' and (body(m) == f'Return exactly {marker}' if exact else marker in body(m))]
        check(len(incoming) == 1, f'{label}: expected one persisted incoming message')
        if len(incoming) != 1:
            return
        user = incoming[0]
        metadata = (user.get('providerMetadata') or {}).get('conversationMessage') or {}
        expected = {'sourceConversationId': source['id'], 'sourceConversationTitle': source['title'], 'targetConversationId': target['id'], 'targetConversationTitle': target['title'], 'message': body(user)}
        check(all(metadata.get(k) == v for k,v in expected.items()), f'{label}: incoming provenance mismatch')
        check(any(all(o.get(k) == v for k,v in expected.items()) for o in outgoing(source['id'])), f'{label}: outgoing provenance missing')
        delivery = (user.get('providerMetadata') or {}).get('subagentDelivery') or {}
        check(delivery.get('deliveryStatus') == 'received', f'{label}: no durable received receipt')
        check(delivery.get('executionStatus') == 'completed', f'{label}: receipt does not prove processing completed')
        check(delivery.get('messageId') == user['id'] and delivery.get('receiptId') == user.get('generationRunId') and bool(delivery.get('generationRunId')), f'{label}: receipt message/generation binding mismatch')
        transitions = [event for event in evidence.get('deliveryTimeline', []) if event.get('receipt', {}).get('receiptId') == delivery.get('receiptId')]
        check(any(event['event'] == 'accept' and event['receipt'].get('executionStatus') == 'processing' for event in transitions), f'{label}: no observed durable received/processing transition')
        check(any(event['event'] == 'finish' and event['receipt'].get('executionStatus') == 'completed' for event in transitions), f'{label}: no observed durable completion transition')
        source_receipts = [m for m in messages(source['id']) if m['id'] == delivery.get('sourceMessageId')]
        check(len(source_receipts) == 1, f'{label}: missing durable receipt in source chat')
        if source_receipts:
            check((source_receipts[0].get('providerMetadata') or {}).get('subagentDeliveryReceipt') == delivery, f'{label}: sender/receiver receipts differ')
        history = delivery.get('attemptHistory') or []
        attempt_ids = [attempt.get('generationRunId') for attempt in history] + [delivery.get('generationRunId')]
        check(len(set(attempt_ids)) == len(attempt_ids) and None not in attempt_ids, f'{label}: duplicate/missing attempt generation identity')
        check(delivery.get('attempt', 1) == len(attempt_ids), f'{label}: attempt counter/history mismatch')
        check(attempt_ids[0] == delivery.get('receiptId'), f'{label}: original attempt must retain stable receipt identity')
        for attempt in history:
            old = [m for m in messages(target['id']) if m['role'] == 'assistant' and m.get('generationRunId') == attempt.get('generationRunId')]
            check(attempt.get('executionStatus') in ('failed', 'cancelled') and bool(attempt.get('error')), f'{label}: prior failed attempt lacks explicit error accounting')
            check(len(old) == 1 and old[0].get('lifecycleStatus') == attempt.get('executionStatus'), f'{label}: prior failure does not match persisted assistant lifecycle')
            check(any(event['event'] == 'finish' and event['receipt'].get('generationRunId') == attempt.get('generationRunId') and event['receipt'].get('executionStatus') == attempt.get('executionStatus') for event in transitions), f'{label}: prior failed attempt has no observed terminal transition')
        replies = [m for m in messages(target['id']) if m['role'] == 'assistant' and m.get('generationRunId') == delivery.get('generationRunId')]
        check(len(replies) == 1, f'{label}: missing/duplicate persisted assistant response')
        if len(replies) == 1:
            check(replies[0].get('lifecycleStatus') == 'completed', f'{label}: assistant response not completed')
            check(delivery.get('text') == body(replies[0]), f'{label}: completed receipt text differs from actual persisted response')
            check(body(replies[0]).strip() == marker if exact else marker in body(replies[0]), f'{label}: incorrect real response')
    check(not any(c.get('parentConversationId') for c in baseline['conversations']), 'baseline must have no seeded descendants')
    check(len(evidence['started']) == len(selected_cases), 'unexpected real parent case count')
    check(len(evidence['delegations']) == len(selected_cases), 'unexpected durable ACP delegation receipt count')
    check(len([c for c in conversations.values() if c.get('parentConversationId')]) == expected_descendants, f'expected {expected_descendants} descendants for declared cases')
    for provider in ('cursor', 'kiro'):
        for scenario in ('single', 'team'):
            label = f'{provider}/{scenario}'
            if label not in selected_cases:
                continue
            start = next((s for s in evidence['started'] if s['provider'] == provider and s['scenario'] == scenario), None)
            check(start is not None, f'{label}: missing execution')
            if start is None:
                continue
            root = conversations[manifest['providers'][provider]['roots'][scenario]]
            check(runs.get(start['runId'], {}).get('status') == 'completed', f'{label}: parent run not completed')
            direct = [c for c in conversations.values() if c.get('parentConversationId') == root['id']]
            check(len(direct) == 1, f'{label}: expected exactly one direct child')
            pcalls = list(calls(root['id']).values())
            check(pcalls.count('spawn_subagent' if scenario == 'single' else 'spawn_subagent_team') == 1, f'{label}: expected one native spawn call')
            check(pcalls.count('message_subagent') == 1, f'{label}: parent should follow up exactly its direct child')
            receipt = next((d for d in evidence['delegations'] if json.loads(d.get('result') or '{}').get('invocationId') == start['invocationId']), None)
            check(receipt is not None and receipt['state'] == 'completed', f'{label}: missing completed durable delegation receipt')
            if len(direct) != 1:
                continue
            child = direct[0]
            result = json.loads(receipt.get('result') or '{}') if receipt else {}
            check(result.get('subagentId') == child['id'] and result.get('conversationId') == child['id'], f'{label}: top-level child UUID mismatch')
            if scenario == 'single':
                check(child['title'] == 'Revisor de contratos' and child['targetId'] == manifest['singleAgentId'], f'{label}: wrong single name or agent')
                for phase in ('SPAWN', 'FOLLOW'):
                    verify_exchange(root, child, f'{start["marker"]}{phase}1')
                descendants = [child]
            else:
                check(child['title'] == 'Coordenador da revisão' and child['targetId'] == manifest['leaderAgentId'], f'{label}: wrong leader name or agent')
                workers = [c for c in conversations.values() if c.get('parentConversationId') == child['id']]
                check(len(workers) == 2, f'{label}: leader should own two persisted workers')
                check({r.get('subagentId') for r in result.get('results', [])} == {c['id'] for c in workers}, f'{label}: worker receipt UUIDs differ from durable tree')
                lcalls = list(calls(child['id']).values())
                check(lcalls.count('spawn_subagent') == 2, f'{label}: leader must actually spawn both workers')
                check(lcalls.count('message_subagent') == 2, f'{label}: leader must actually message both workers')
                for phase in ('SPAWN', 'FOLLOW'):
                    verify_exchange(root, child, f'{start["marker"]}LEADER{phase}', exact=False)
                for worker in workers:
                    check(worker['targetId'] in manifest['workerAgentIds'], f'{label}: unexpected worker agent')
                    if worker['targetId'] not in manifest['workerAgentIds']:
                        continue
                    index = manifest['workerAgentIds'].index(worker['targetId']) + 1
                    check(worker['title'] == ('Analista de contratos' if index == 1 else 'Revisor de testes'), f'{label}: wrong worker name')
                    for phase in ('SPAWN', 'FOLLOW'):
                        verify_exchange(child, worker, f'{start["marker"]}{phase}{index}')
                descendants = [child] + workers
            scenarios.append({'provider': provider, 'scenario': scenario, 'rootId': root['id'], 'children': [{'id': c['id'], 'name': c['title'], 'parentId': c['parentConversationId']} for c in descendants], 'parentCalls': pcalls})
    return {'passed': not failures, 'failures': failures, 'scenarios': scenarios, 'children': sum(len(s['children']) for s in scenarios), 'nativeModel': manifest['nativeModel'], 'scope': 'independent persisted leader/worker tree verification; completion requires actual lifecycle, response, tool-call and provenance evidence'}


def verify(folder, selected_cases=None):
    manifest = json.loads((folder / 'manifest.json').read_text())
    evidence = json.loads((folder / 'evidence.json').read_text())
    baseline = json.loads((folder / 'baseline.json').read_text())
    if manifest.get('validationMode') == 'real-native-leader-teams':
        return verify_leader_teams(folder, manifest, evidence, baseline, selected_cases)
    conversations = {c['id']: c for c in evidence['conversations']}
    runs = {r['id']: r for r in evidence['runs']}
    failures, scenarios = [], []

    def check(condition, reason):
        if not condition:
            failures.append(reason)

    check(not any(c.get('parentConversationId') for c in baseline['conversations']), 'baseline must contain no seeded children')
    check(len(evidence['started']) == 4, 'expected four real parent runs')
    check(len(evidence['delegations']) == 4, 'expected four persisted delegation receipts')
    for provider in ('cursor', 'kiro'):
        for scenario, expected_count in (('single', 1), ('team', 2)):
            label = f'{provider}/{scenario}'
            start = next((s for s in evidence['started'] if s['provider'] == provider and s['scenario'] == scenario), None)
            check(start is not None, f'{label}: missing execution')
            if start is None:
                continue
            root_id = manifest['providers'][provider]['roots'][scenario]
            root = conversations[root_id]
            check(runs[start['runId']]['status'] == 'completed', f'{label}: parent run did not complete')
            children = [c for c in conversations.values() if c.get('parentConversationId') == root_id]
            check(len(children) == expected_count, f'{label}: incorrect child count')
            parts = [p for m in evidence['messages'] if m.get('conversationId') == root_id for p in m.get('streamParts') or []]
            calls = {p['toolCallId']: tool_name(p) for p in parts if p['type'] == 'tool-call' and p.get('toolCallId') and not p['toolCallId'].startswith('delivery:') and tool_name(p)}
            spawn = 'spawn_subagent' if scenario == 'single' else 'spawn_subagent_team'
            check(list(calls.values()).count(spawn) == 1, f'{label}: expected one {spawn} call')
            check(list(calls.values()).count('message_subagent') == expected_count, f'{label}: incorrect follow-up call count')
            outgoing = [o['conversationMessage'] for p in parts if p['type'] == 'tool-result' for o in objects(p.get('output')) if isinstance(o.get('conversationMessage'), dict)]
            receipt = next((d for d in evidence['delegations'] if json.loads(d['result']).get('invocationId') == start['invocationId']), None)
            check(receipt is not None and receipt['state'] == 'completed', f'{label}: missing completed receipt')
            returned_ids = {r.get('subagentId') for r in json.loads(receipt['result']).get('results', [])} if receipt else set()
            check(returned_ids == {c['id'] for c in children}, f'{label}: returned IDs differ from durable children')
            for child in children:
                check(child['projectId'] == root['projectId'], f'{label}: child project mismatch')
                check(child['targetId'] in manifest['nativeChildAgentIds'], f'{label}: unexpected child agent')
                index = manifest['nativeChildAgentIds'].index(child['targetId']) + 1
                messages = [m for m in evidence['messages'] if m.get('conversationId') == child['id']]
                for phase in ('SPAWN', 'FOLLOW'):
                    marker = f"{start['marker']}{phase}{index}"
                    incoming = [m for m in messages if m['role'] == 'user' and body(m) == f'Return exactly {marker}']
                    check(len(incoming) == 1, f'{label}/{child["title"]}/{phase}: missing or duplicate incoming message')
                    if len(incoming) != 1:
                        continue
                    user = incoming[0]
                    expected = {'sourceConversationId': root_id, 'sourceConversationTitle': root['title'], 'targetConversationId': child['id'], 'targetConversationTitle': child['title'], 'message': body(user)}
                    check((user.get('providerMetadata') or {}).get('conversationMessage') == expected, f'{label}/{phase}: incoming provenance mismatch')
                    check(expected in outgoing, f'{label}/{phase}: outgoing receipt missing')
                    replies = [m for m in messages if m['role'] == 'assistant' and m.get('generationRunId') == user.get('generationRunId')]
                    check(len(replies) == 1 and body(replies[0]).strip() == marker and replies[0].get('lifecycleStatus') == 'completed', f'{label}/{child["title"]}/{phase}: incorrect persisted response')
            scenarios.append({'provider': provider, 'scenario': scenario, 'rootId': root_id, 'children': [{'id': c['id'], 'name': c['title']} for c in children], 'calls': list(calls.values())})
    return {'passed': not failures, 'failures': failures, 'scenarios': scenarios, 'children': sum(len(s['children']) for s in scenarios), 'nativeModel': manifest['nativeModel'], 'scope': 'independent verification of exported persisted evidence; visual links verified separately'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=pathlib.Path)
    parser.add_argument('--cases', '--case', dest='cases', help='Explicit supplemental cases, for example kiro/single or cursor/team,kiro/team')
    args = parser.parse_args()
    selected_cases = args.cases.split(',') if args.cases else None
    if selected_cases and any(item not in ['cursor/single', 'cursor/team', 'kiro/single', 'kiro/team'] for item in selected_cases):
        parser.error('Unsupported supplemental case')
    result = verify(args.folder, selected_cases)
    result['selectedCases'] = selected_cases or ['cursor/single', 'cursor/team', 'kiro/single', 'kiro/team']
    (args.folder / ('supplemental-verification.json' if selected_cases else 'independent-verification.json')).write_text(json.dumps(result, indent=2))
    print(json.dumps({'passed': result['passed'], 'children': result['children'], 'failures': result['failures']}))
    raise SystemExit(0 if result['passed'] else 1)
