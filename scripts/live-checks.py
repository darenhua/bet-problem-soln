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


def raw_results(path, tool):
    """The raw, non-error results of every call to a Linear tool, in call order, parsed as JSON where possible."""
    uses = [b for b in blocks(path, 'tool_use') if b.get('name', '').endswith('__' + tool)]
    res = {b.get('tool_use_id'): b for b in blocks(path, 'tool_result')}
    out = []
    for u in uses:
        r = res.get(u['id'])
        if r is None or r.get('is_error'):
            continue
        t = text_of(r['content'])
        try:
            out.append(json.loads(t))
        except ValueError:
            out.append(t)
    return out


def ref(o):
    if not isinstance(o, dict) or not o.get('id') or not o.get('url'):
        raise SystemExit('a create result without id/url: ' + json.dumps(o)[:400])
    return {'id': o['id'], 'url': o['url'], 'name': o.get('name') or o.get('title') or ''}


W_NODE = {"id": "G1", "parentId": None, "kind": "goal", "title": "Write check", "problem": "-", "rationale": "-", "context": "-",
          "candidateSolution": "-", "dependsOnIds": [], "criterion": "-", "verificationScope": "-", "stage": "open", "evidenceIds": []}


def w_bet(prefix, **kw):
    b = {"id": "B-W", "kind": "output", "rootId": "G1", "targetNodeId": "G1", "scopeNodeIds": ["G1"], "title": "B-W",
         "hypothesis": "-", "outputGoal": "-", "supportsDeliverableId": None,
         "protocol": {"task": "-", "baseline": "-", "successCriterion": "-", "questions": [], "metrics": []},
         "dueAt": None, "phase": "explore", "planVersion": 1, "startSeq": 0, "nextAction": "-", "review": None}
    b.update(kw)
    return b


def w_deliv(prefix, **kw):
    d = {"id": "D-W", "betId": "B-W", "title": prefix + " · deliverable", "linearProject": None,
         "spec": {"kind": "artifact", "desiredOutput": "-", "approach": "-", "format": "-"},
         "acceptance": ["-"], "status": "exploring", "tickets": [], "selectedArtifactIds": [], "readyEvidenceIds": []}
    d.update(kw)
    return d


def batch(rid, rev, pairs):
    return json.dumps({"expectedRevision": rev, "requestId": rid,
                       "commands": [{"type": t, "reason": "live write check", "sourceIds": [], "value": v} for t, v in pairs]})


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
    elif cmd == 'wsetup':
        print(batch('w-setup', 0, [("node.put", W_NODE), ("bet.put", w_bet(args[0])), ("deliverable.put", w_deliv(args[0]))]))
    elif cmd == 'raw':
        r = raw_results(args[0], args[1])
        if not r:
            sys.exit(1)
        print(json.dumps(r, indent=1))
    elif cmd == 'refs':
        ini, projs, iss = raw_results(args[0], 'save_initiative'), raw_results(args[0], 'save_project'), raw_results(args[0], 'save_issue')
        if len(ini) != 1 or len(projs) != 2 or len(iss) != 1:
            sys.exit(f'expected 1 initiative, 2 projects, 1 issue; got {len(ini)}, {len(projs)}, {len(iss)}')
        t = iss[0]
        print(json.dumps({"initiative": ref(ini[0]), "explore": ref(projs[0]), "project": ref(projs[1]),
                          "ticketRef": {"id": t['id'], "url": t['url'], "title": t.get('title', '')}, "ticket": t['id'],
                          "prefix": (ini[0].get('name') or '').removesuffix(' · bet')}))
    elif cmd == 'summary':
        r = json.load(sys.stdin)
        print(f"initiative {r['initiative']['id']}, explore project {r['explore']['id']}, deliverable project {r['project']['id']}, ticket {r['ticket']}")
    elif cmd == 'created':  # each created entity has a context report carrying its id and URL
        r = json.loads(args[0])
        texts = [json.dumps(e['data']['payload']) for e in json.load(sys.stdin) if e['data']['payload']['kind'] == 'context']
        want = [r['initiative'], r['explore'], r['project'], r['ticketRef']]
        miss = [w['id'] for w in want if not any(w['id'] in t and w['url'] in t for t in texts)]
        if miss:
            sys.exit('no create report for ' + ', '.join(miss))
    elif cmd == 'has_key':
        sys.exit(0 if args[0] in json.dumps(json.load(sys.stdin)) else 1)
    elif cmd == 'wlink':  # the tree manager's apply: 'project' links only the project; 'full' links everything
        r = json.load(sys.stdin)
        prefix = r['prefix']
        if args[0] == 'project':
            print(batch('w-link-project', int(args[1]), [("deliverable.put", w_deliv(prefix, linearProject=r['project']))]))
        else:
            t = dict(r['ticketRef'], nodeIds=["G1"])
            print(batch('w-link-full', int(args[1]), [
                ("bet.put", w_bet(prefix, linearInitiative=r['initiative'], exploreProject=r['explore'])),
                ("deliverable.put", w_deliv(prefix, linearProject=r['project'], tickets=[t], status="implementing"))]))
    elif cmd == 'initiative_has':
        r = json.loads(args[1])
        body = json.dumps(raw_results(args[0], 'get_initiative'))
        sys.exit(0 if all(r[k]['id'] in body or r[k]['name'] in body for k in ('explore', 'project')) else 1)
    else:
        sys.exit('unknown command ' + cmd)


if __name__ == '__main__':
    main(*sys.argv[1:])
