"""Independently verify exported real ACP evidence; never contacts providers or databases."""
import argparse
import datetime
import json
import pathlib
import re

ROUTES = [('root', 'side'), ('side', 'root'), ('root', 'subagent'), ('subagent', 'root')]
FIELDS = ('sourceConversationId', 'sourceConversationTitle', 'targetConversationId', 'targetConversationTitle', 'message')


def text(value):
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return ''.join(item.get('text', '') for item in value if isinstance(item, dict) and item.get('type') == 'text')
    return ''


def receipts(value, depth=0):
    if depth > 12:
        return []
    if isinstance(value, str):
        try:
            return receipts(json.loads(value), depth + 1)
        except (ValueError, TypeError):
            return []
    if not isinstance(value, dict) or value.get('success') is False or value.get('isError') is True:
        return []
    result = []
    direct = value.get('conversationMessage')
    if isinstance(direct, dict) and all(isinstance(direct.get(key), str) for key in FIELDS):
        result.append({key: direct[key] for key in FIELDS})
    for key in ('extra', 'Json', 'result', 'data', 'output'):
        if key in value:
            result.extend(receipts(value[key], depth + 1))
    for item in value.get('items', []) if isinstance(value.get('items'), list) else []:
        result.extend(receipts(item, depth + 1))
    for part in value.get('content', []) if isinstance(value.get('content'), list) else []:
        if isinstance(part, dict) and part.get('type') == 'text':
            result.extend(receipts(part.get('text'), depth + 1))
    return result


def verify(folder, selected_routes=None):
    manifest = json.loads((folder / 'manifest.json').read_text())
    evidence = json.loads((folder / 'evidence.json').read_text())
    messages = evidence['messages']
    runs = {run['id']: run for run in evidence['runs']}
    started = {item['marker']: item for item in evidence.get('started', [])}
    incoming = []
    for message in messages:
        body = text(message.get('content'))
        match = re.match(r'^ACK_ONLY\s+([A-Za-z0-9_]+)(?::|\s|$)', body)
        if message.get('role') == 'user' and match:
            incoming.append((message, match[1]))
    marker_counts = {}
    for _, marker in incoming:
        marker_counts[marker] = marker_counts.get(marker, 0) + 1
    candidates = []
    matrix = []
    failures = []
    for provider in ('kiro', 'cursor'):
        config = manifest['providers'][provider]
        for source, target in ROUTES:
            if selected_routes and f'{source}-to-{target}' not in selected_routes:
                continue
            route_candidates = []
            expected = {
                'sourceConversationId': config[source],
                'sourceConversationTitle': config.get(source + 'Title', f'{provider.capitalize()} {source.capitalize()}'),
                'targetConversationId': config[target],
                'targetConversationTitle': config.get(target + 'Title', f'{provider.capitalize()} {target.capitalize()}'),
            }
            for message, marker in incoming:
                provenance = (message.get('providerMetadata') or {}).get('conversationMessage') or {}
                initiated = started.get(marker, {})
                scenario = initiated.get('scenario', '').removesuffix('-verified')
                belongs = provenance.get('sourceConversationId') == config[source] and provenance.get('targetConversationId') == config[target]
                belongs = belongs or (initiated.get('provider') == provider and scenario == f'{source}-to-{target}')
                if not belongs:
                    continue
                body = text(message.get('content'))
                flags = {key: provenance.get(key) == value for key, value in expected.items()}
                flags['messageMatches'] = provenance.get('message') == body
                flags['targetConversationMatches'] = message.get('conversationId') == config[target]
                flags['exactlyOneIncoming'] = marker_counts[marker] == 1
                receivers = [item for item in messages if item.get('role') == 'assistant' and item.get('conversationId') == config[target] and marker + '_RECEIVED' in text(item.get('content')) and item.get('generationRunId') == message.get('generationRunId')]
                senders = [item for item in messages if item.get('role') == 'assistant' and item.get('conversationId') == config[source] and marker + '_SENT' in text(item.get('content'))]
                if initiated.get('runId'):
                    senders = [item for item in senders if item.get('generationRunId') == initiated['runId']]
                matching = []
                for sender in senders:
                    for part in sender.get('streamParts') or []:
                        if part.get('type') != 'tool-result':
                            continue
                        if any(all(receipt.get(key) == provenance.get(key) for key in FIELDS) for receipt in receipts(part.get('output'))):
                            matching.append(sender)
                flags['destinationAck'] = bool(receivers)
                flags['sourceSentAck'] = bool(senders)
                flags['sourceToolReceipt'] = bool(matching)
                source_runs = [runs.get(item.get('generationRunId'), {}) for item in senders]
                flags['sourceRunCompleted'] = any(run.get('status') == 'completed' for run in source_runs)
                flags['destinationRunCompleted'] = runs.get(message.get('generationRunId'), {}).get('status') == 'completed'
                candidate = {'provider': provider, 'route': f'{source}-to-{target}', 'marker': marker, 'createdAt': message.get('createdAt'), 'valid': all(flags.values()), 'flags': flags,
                             'messageIds': {'incoming': message['id'], 'sourceAssistant': [item['id'] for item in senders], 'destinationAssistant': [item['id'] for item in receivers], 'receiptAssistant': sorted({item['id'] for item in matching})},
                             'runIds': {'source': sorted({item.get('generationRunId') for item in senders if item.get('generationRunId')}), 'destination': message.get('generationRunId')},
                             'diagnostic': 'legacy Cursor result without receipt' if provider == 'cursor' and not matching and senders else None}
                candidates.append(candidate)
                route_candidates.append(candidate)
            valid = sorted((item for item in route_candidates if item['valid']), key=lambda item: item.get('createdAt') or '')
            chosen = valid[-1] if valid else None
            matrix.append({'provider': provider, 'route': f'{source}-to-{target}', 'valid': bool(chosen), 'selected': chosen, 'candidateCount': len(route_candidates), 'diagnosticMarkers': [item['marker'] for item in route_candidates if not item['valid']]})
            if not chosen:
                failures.append({'provider': provider, 'route': f'{source}-to-{target}', 'reason': 'No fully valid exported candidate'})
    if selected_routes:
        expected_count = 2 * len(selected_routes)
        if len(evidence.get('started', [])) != expected_count or len(incoming) != expected_count:
            failures.append({'reason': 'Declared route count does not match all started sends and actual incoming messages'})
        if any(run.get('status') != 'completed' for run in runs.values()):
            failures.append({'reason': 'An actual generation run is not completed'})
    duplicates = {marker: count for marker, count in marker_counts.items() if count != 1}
    return {'generatedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'scope': 'Exported manifest.json and evidence.json only; no provider calls or database mutations', 'titleSource': 'Manifest title fields when present, otherwise fixture seed naming: provider.capitalize + role.capitalize (conversation-messages-real-acp.ts)', 'success': not failures and not duplicates, 'validRoutes': sum(item['valid'] for item in matrix), 'expectedRoutes': 2 * len(selected_routes or ROUTES), 'totalCandidateMessages': len(incoming), 'duplicateIncomingMarkers': duplicates, 'matrix': matrix, 'failures': failures, 'candidates': candidates}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--folder', type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[2] / 'output/playwright/conversation-messages-real')
    parser.add_argument('--routes', help='Explicit comma-separated routes; all actual sends remain counted')
    args = parser.parse_args()
    selected_routes = args.routes.split(',') if args.routes else None
    if selected_routes and (len(set(selected_routes)) != len(selected_routes) or not set(selected_routes) <= {f'{a}-to-{b}' for a,b in ROUTES}):
        parser.error('Unknown or duplicate route')
    report = verify(args.folder, selected_routes)
    output = args.folder / 'final-verification.json'
    output.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'report': str(output), 'success': report['success'], 'validRoutes': report['validRoutes'], 'expectedRoutes': report['expectedRoutes'], 'totalCandidateMessages': report['totalCandidateMessages'], 'failures': report['failures']}))
