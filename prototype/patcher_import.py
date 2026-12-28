"""Bounded Patcher v4 saved graph reader; never loads native plugins.

Audio routing and synchronized plugin snapshots are distinct from controller
execution. Unknown native metadata is retained rather than treated as bypass.
"""
import hashlib
import math
import struct
from patcher_controller_import import decode_patcher_controller

MAX_BYTES = 8 * 1024 * 1024
MAX_NODES = 128
MAX_ROUTES = 1024


def chunks(data, start=0, end=None):
    end = len(data) if end is None else end
    count = 0
    while start < end:
        if count >= 8192 or end - start < 12:
            raise ValueError('Invalid Patcher chunk header/count')
        tag, size = struct.unpack_from('<IQ', data, start)
        a = start + 12
        if size > end - a:
            raise ValueError('Patcher chunk exceeds container')
        yield tag, a, a + size
        start = a + size
        count += 1


def _text(data):
    if len(data) > 2048:
        raise ValueError('Patcher label exceeds bound')
    return data.decode('utf-16-le').rstrip('\0')


def _surface(data):
    if len(data) < 4 or struct.unpack_from('<I', data)[0] != 1:
        return None
    values = []
    seen = set()
    current = None
    for tag, a, b in chunks(data, 4):
        if tag == 2100:
            current = {}
        elif tag == 2101:
            current = None
        elif tag == 2103 and current is not None:
            current['name'] = _text(data[a:b])[:128]
        if tag != 2102:
            continue
        if b - a != 12 or len(values) >= 2048:
            raise ValueError('Invalid Surface numeric control')
        value, default, identity = struct.unpack_from('<ffI', data, a)
        # Some Surface knobs have a current value but no saved reset point.
        if default == -2048.0:
            default=value
            if current is None:current={}
            current['defaultUnset']=True
        if identity in seen or not all(math.isfinite(v) and 0 <= v <= 1 for v in (value, default)):
            raise ValueError('Invalid Surface control value/ID')
        seen.add(identity)
        if current is None:current = {}
        current.update(id=identity, value=value, defaultValue=default)
        values.append(current)
    return values


def decode_patcher(payload, decode_effect, offset=0, depth=0):
    """Callback accepts (plugin, bytes, absolute_offset, depth).

    Unsupported child FX remain explicit; parsing success is not playability.
    """
    if len(payload) < 4 or len(payload) > MAX_BYTES or depth >= 3:
        raise ValueError('Patcher size/depth exceeds bound')
    if struct.unpack_from('<I', payload)[0] != 4:
        raise ValueError('Unsupported Patcher state version')
    nodes, pending, external = [], [], {}
    side_inputs={}
    ports, node_ids = {}, set()
    for tag, a, b in chunks(payload, 4):
        if tag != 0:
            continue
        children = list(chunks(payload, a, b))
        if not children:
            continue
        kind = children[0][0]
        if kind == 5000:
            if len(nodes) >= MAX_NODES or children[0][2] - children[0][1] != 40:
                raise ValueError('Invalid Patcher node count/header')
            meta = struct.unpack_from('<10I', payload, children[0][1])
            identity = meta[1]
            if identity in node_ids:
                raise ValueError('Duplicate Patcher node ID')
            node_ids.add(identity)
            node = dict(id=identity, metadata=list(meta), ports=[])
            state = None
            unique = set()
            for child, c, d in children[1:]:
                if child in (5004, 5005, 5007, 5010):
                    if child in unique:
                        raise ValueError('Duplicate Patcher node field')
                    unique.add(child)
                if child == 5004:
                    node['plugin'] = _text(payload[c:d])
                elif child == 5010:
                    node['caption'] = _text(payload[c:d])
                elif child == 5005:
                    state = (c, d)
                elif child == 5007:
                    if d - c != 40:
                        raise ValueError('Invalid Patcher node metadata')
                    node['extraMetadata'] = list(struct.unpack_from('<10I', payload, c))
                elif child == 5009:
                    if d - c != 28 or len(node['ports']) >= 512:
                        raise ValueError('Invalid Patcher port')
                    p = struct.unpack_from('<7I', payload, c)
                    if p[2] in ports or len(ports) >= 4096:
                        raise ValueError('Duplicate Patcher port ID')
                    port = dict(id=p[2], kind=p[0], index=p[1], input=bool(p[4] & 1))
                    node['ports'].append(port)
                    ports[p[2]] = (identity, port)
            if state is None or not node.get('plugin'):
                raise ValueError('Patcher node missing plugin/state')
            c, d = state
            data = payload[c:d]
            node['stateOffset'] = offset + c
            node['stateBytes'] = d - c
            node['stateSha256'] = hashlib.sha256(data).hexdigest()
            node['effect'] = decode_effect(node['plugin'], data, offset + c, depth + 1)
            if node['plugin'] == 'Control Surface':
                node['controls'] = _surface(data)
            elif node['plugin'] == 'Fruity X-Y-Z Controller':
                node['controller'] = decode_patcher_controller(node['plugin'], data)
            nodes.append(node)
        elif kind == 1400:
            _, c, d = children[0]
            if d - c != 28:
                raise ValueError('Invalid Patcher external port')
            p = struct.unpack_from('<7I', payload, c)
            endpoint = 'input' if p[0] == 1000 and p[3] == 7 else 'output' if p[0] == 1001 and p[3] == 6 else None
            if (p[3]==5 and p[0]>1001 and p[1:3]==(0,0) and p[5:]==(0,0)
                    and p[4]&255==2 and 1<=p[4]>>8<=500 and p[0] not in ports and len(side_inputs)<32):
                side_inputs[p[0]]=p[4]>>8
                ports[p[0]]=('sidechain',dict(id=p[0],kind=0,index=0,input=False))
                continue
            if endpoint is None or endpoint in external or p[0] in ports:
                raise ValueError('Unknown/duplicate Patcher external port')
            external[endpoint] = p[0]
            ports[p[0]] = (endpoint, dict(id=p[0], kind=0, index=0, input=endpoint == 'output'))
        elif kind == 1300:
            _, c, d = children[0]
            if d - c != 32 or len(pending) >= MAX_ROUTES:
                raise ValueError('Invalid Patcher route count/size')
            dst, z1, src, z2, gain, version, route_kind, z3 = struct.unpack_from('<IIIIfIII', payload, c)
            if any((z1, z2, z3)) or (version!=2 and not (version==0 and route_kind==0)) or route_kind not in (0, 2) or not math.isfinite(gain) or abs(gain) > 16:
                raise ValueError('Unsupported Patcher route profile')
            pending.append((src, dst, gain, route_kind))
    if set(external) != {'input', 'output'}:
        raise ValueError('Patcher external audio ports missing')
    audio, control = [], []
    for src, dst, gain, kind in pending:
        if src not in ports or dst not in ports:
            raise ValueError('Patcher route has unknown port')
        source, sp = ports[src]
        target, tp = ports[dst]
        if sp['kind'] != kind or tp['kind'] != kind or sp['input'] or not tp['input']:
            raise ValueError('Patcher route direction/kind mismatch')
        if source=='sidechain':
            node=next((n for n in nodes if n['id']==target),None)
            if (node is None or tp['index']!=1 or gain!=1 or node['effect']['type']!='sidechainCompressor'
                    or node['effect'].get('sidechainOrdinal')!=1 or 'detectorOrdinal' in node):
                raise ValueError('Unsupported external detector route')
            node['detectorOrdinal']=side_inputs[src]
            node['detectorPorts']=[src,dst]
            continue
        route = dict(fromPort=src, toPort=dst, gain=gain)
        route.update({'from': source, 'to': target})
        (audio if kind == 0 else control).append(route)
    graph = dict(version=4, nodes=nodes, audioRoutes=audio, controlRoutes=control, external=external)
    # Validate all audio cycles, including disconnected components.
    adjacency = {n['id']: [] for n in nodes}
    indegree = {n['id']: 0 for n in nodes}
    for r in audio:
        if isinstance(r['from'], int) and isinstance(r['to'], int):
            adjacency[r['from']].append(r['to'])
            indegree[r['to']] += 1
    ready = [n for n, degree in indegree.items() if degree == 0]
    visited = 0
    while ready:
        n = ready.pop()
        visited += 1
        for target in adjacency[n]:
            indegree[target] -= 1
            if indegree[target] == 0:
                ready.append(target)
    if visited != len(nodes):
        raise ValueError('Patcher audio feedback requires an explicit delay model')
    return dict(type='patcher', graph=graph, fidelity='saved-static-graph-independent-dsp', implementationStatus='partial',
                controllerExecution=False, decodeWarning='Controller metadata retained; browser determines supported live links. Native smoothing and DSP are approximate.')
