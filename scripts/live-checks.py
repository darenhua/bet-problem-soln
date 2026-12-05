"""Helpers for scripts/live-checks.sh: read stream-json transcripts and organizer JSON. Exit 1 means "no"."""
import json
import re
import sys


def events(path):
    out = []
    with open(path) as f:
        for line in f:
            try:
                out.append(json.loads(line))
            except ValueError:
                pass
    return out


def blocks(path, kind):
    for e in events(path):
        content = (e.get('message') or {}).get('content')
        if isinstance(content, list):
            for b in content:
                if isinstance(b, dict) and b.get('type') == kind:
                    yield b


def text_of(content):
    if isinstance(content, str):
        return content
    return ''.join(c.get('text', '') for c in content if isinstance(c, dict))


def ticket_states(pending):
    return [e for e in pending if e['data']['payload']['kind'] == 'ticket_state']


def main(cmd, *args):
    if cmd == 'result':  # the final result text of a transcript
        results = [e for e in events(args[0]) if e.get('type') == 'result']
        print(results[-1].get('result', '') if results else '')
    elif cmd == 'init':  # the session id
        print(next(e['session_id'] for e in events(args[0]) if e.get('type') == 'system' and e.get('subtype') == 'init'))
    elif cmd == 'called':  # was the tool called, with a non-error result?
        ids = {b['id'] for b in blocks(args[0], 'tool_use') if b.get('name') == args[1]}
        good = [b for b in blocks(args[0], 'tool_result') if b.get('tool_use_id') in ids and not b.get('is_error')]
        print(len(good))
        sys.exit(0 if good else 1)
    elif cmd == 'unsandboxed':  # did any Bash call disable its sandbox?
        sys.exit(0 if any(b.get('name') == 'Bash' and b.get('input', {}).get('dangerouslyDisableSandbox') for b in blocks(args[0], 'tool_use')) else 1)
    elif cmd == 'issue':  # the raw get_issue result, reduced to the fields the checks use
        ids = {b['id'] for b in blocks(args[0], 'tool_use') if b.get('name', '').endswith('get_issue')}
        raw = [text_of(b['content']) for b in blocks(args[0], 'tool_result') if b.get('tool_use_id') in ids and not b.get('is_error')]
        if not raw:
            sys.exit('no get_issue result in ' + args[0])
        i = json.loads(raw[-1])
        hist = i.get('stateHistory') or []
        print(json.dumps({'status': i['status'], 'url': i['url'], 'title': i['title'], 'history': len(hist),
                          'stateId': hist[-1]['state']['id'] if hist else None}))
    elif cmd == 'field':
        print(json.load(sys.stdin)[args[0]])
    elif cmd == 'has':  # does a transcript line match the regex?
        try:
            body = open(args[0]).read()
        except OSError:
            sys.exit(1)
        sys.exit(0 if re.search(args[1], body) else 1)
    elif cmd == 'count':
        print(sum(1 for e in json.load(sys.stdin) if e['data']['payload']['kind'] == args[0]))
    elif cmd == 'last':
        print([e for e in json.load(sys.stdin) if e['data']['payload']['kind'] == args[0]][-1]['id'])
    elif cmd == 'transition':  # the pending ticket_state whose before/after state ids match Linear's
        before, after = json.loads(args[0]), json.loads(args[1])
        for e in reversed(ticket_states(json.load(sys.stdin))):
            p = e['data']['payload']
            if p['before']['stateId'] == before['stateId'] and p['after']['stateId'] == after['stateId'] \
                    and p['after']['name'] == after['status']:
                print(e['id'])
                return
        sys.exit(1)
    elif cmd == 'setup':  # the setup batch: one goal, bet B-LIVE, deliverable D-LIVE linking the ticket
        # D-LIVE is `implementing` only with its Linear project (optional second argument: {"id","url","name"}, as
        # list_projects / get_project return it); the reducer refuses implementing without one. DRE-6 is in no project,
        # so by default the row stays `exploring` with the ticket linked: the mod tracks a stored ticket either way.
        i, t = json.load(sys.stdin), args[0]
        project = json.loads(args[1]) if len(args) > 1 and args[1] else None
        if project is not None:
            project = {"id": project["id"], "url": project["url"], "name": project.get("name", "")}
        node = {"id": "G1", "parentId": None, "kind": "goal", "title": "Live check", "problem": "-", "rationale": "-", "context": "-",
                "candidateSolution": "-", "dependsOnIds": [], "criterion": "-", "verificationScope": "-", "stage": "open", "evidenceIds": []}
        bet = {"id": "B-LIVE", "kind": "output", "rootId": "G1", "targetNodeId": "G1", "scopeNodeIds": ["G1"], "title": "Live check",
               "hypothesis": "-", "outputGoal": "-", "supportsDeliverableId": None,
               "protocol": {"task": "-", "baseline": "-", "successCriterion": "-", "questions": [], "metrics": []},
               "dueAt": None, "phase": "execute", "planVersion": 1, "startSeq": 0, "nextAction": "-", "review": None}
        deliv = {"id": "D-LIVE", "betId": "B-LIVE", "title": "Live check", "linearProject": project,
                 "spec": {"kind": "artifact", "desiredOutput": "-", "approach": "-", "format": "-"},
                 "acceptance": ["-"], "status": "implementing" if project else "exploring",
                 "tickets": [{"id": t, "url": i['url'], "title": i['title'], "nodeIds": ["G1"]}],
                 "selectedArtifactIds": [], "readyEvidenceIds": []}
        cmds = [{"type": ty, "reason": "live check", "sourceIds": [], "value": v} for ty, v in (("node.put", node), ("bet.put", bet), ("deliverable.put", deliv))]
        print(json.dumps({"expectedRevision": 0, "requestId": "live-setup", "commands": cmds}))
    else:
        sys.exit('unknown command ' + cmd)


if __name__ == '__main__':
    main(*sys.argv[1:])
