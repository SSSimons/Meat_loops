import base64
import gzip
import io
import json
from pathlib import Path
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile

import pytest

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import server
import als_import


def chunk(tag,body):
    return tag+struct.pack('<I',len(body))+body


def mobile():
    header=b'\0'*264+struct.pack('<d',125)
    rack=b'\0'*4+b'10KR'
    lane=chunk(b'DESc',bytes(20))
    clip=struct.pack('<I',64)+b'20LC'+chunk(b'CLHd',struct.pack('<dddI',8,4,0,1))
    clip+=chunk(b'EVN2',struct.pack('<HIdhBBHbB',20,32,.5,64,255,127,0,0,1))
    part=b'\0'*4+b'20HC'+chunk(b'CHHD',b'Keys'.ljust(1024,b'\0'))+chunk(b'TRKH',lane+chunk(b'CLIP',clip))
    return b'10LF'+chunk(b'HEAD',header)+chunk(b'RACK',rack)+chunk(b'CHNL',part)


def test_flm():
    data=mobile()
    p=server.import_source(data,'keys.flm')
    note=p['patterns'][0]['notes'][0]
    assert (p['bpm'],p['ppq'],p['clips'][0]['start'],p['clips'][0]['length'])==(125,128,64,1024)
    assert (note['start'],note['length'],note['key'],note['velocity'],note['slide'])==(32,64,64,128,True)
    with io.BytesIO() as raw:
        with zipfile.ZipFile(raw,'w') as archive:
            archive.writestr('folder/song.flm',data)
        assert server.import_source(raw.getvalue(),'song.zip')['patterns']==p['patterns']
    for bad in [data[:-1],data.replace(b'20LC',b'90LC'),data.replace(b'EVN2',b'BAD!'),
                data.replace(struct.pack('<d',125),struct.pack('<d',float('nan')))]:
        with pytest.raises(ValueError):
            server.import_source(bad,'bad.flm')


def test_warp():
    node=ET.fromstring('<AudioClip><WarpMarkers><WarpMarker BeatTime="0" SecTime="0"/>'
                       '<WarpMarker BeatTime="2" SecTime="1"/><WarpMarker BeatTime="3" SecTime="2"/>'
                       '</WarpMarkers></AudioClip>')
    parts=als_import._warp(node,3,5,1)
    assert [(a,b,c,o['sourceSecondsPerBeat']) for a,b,c,o in parts]==[(3,4,.5,.5),(4,5,1,1)]
    node.find('WarpMarkers')[1].set('SecTime','0')
    assert not als_import._warp(node,3,5,1)


@pytest.mark.parametrize('version,bundle',[(11,False),(12,False),(12,True)])
def test_als_exchange(version,bundle):
    p=server.demo_project()
    p['channels'][0]['mixerInsert']=2
    p['mixer']={'inserts':[{'id':i,'name':f'Bus & {i}','routes':[dict(to=i-1,amount=1)]} for i in (1,2)]}
    p['patterns'][0]['automation']=[dict(target=dict(scope='tempo',parameter='bpm'),
        points=[dict(tick=0,value=112,curve='hold'),dict(tick=96,value=85,curve='hold')])]
    if bundle:
        wav=server.demo_wave('kick')
        p['channels'][0]['sampleData']='data:audio/wav;base64,'+base64.b64encode(wav).decode()
        p['clips'].append(dict(kind='audio',ref=0,track=1,start=48,length=24,offset=0,sourceSecondsPerBeat=.3))
    js="""import {exportAls} from './web/als-export.js';import fs from 'node:fs';
    const [p,version,bundle]=JSON.parse(fs.readFileSync(0,'utf-8'));
    const file=await exportAls(p,'song',1,version,bundle);
    process.stdout.write(Buffer.from(await file.arrayBuffer()));"""
    data=subprocess.check_output(['node','--input-type=module','-e',js],cwd=ROOT,
                                 input=json.dumps([p,version,bundle]).encode())
    result=server.import_source(data,'round.zip' if bundle else 'round.als')
    if bundle:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            assert archive.read('audio/0.wav')==wav
            data=archive.read('Project.als')
        assert result['report']['samples']['resolved']==1
        assert next(c for c in result['clips'] if c['kind']=='audio')['sourceSecondsPerBeat']==pytest.approx(.3)
    root=ET.fromstring(gzip.decompress(data))
    assert root.find('LiveSet/'+('MainTrack' if version==12 else 'MasterTrack')) is not None
    assert len(root.findall('.//MidiNoteEvent'))==sum(len(p['patterns'][0]['notes']) for clip in p['clips'] if clip['kind']=='pattern')
    assert sum(len(a['notes']) for a in result['patterns'])==len(root.findall('.//MidiNoteEvent'))
    assert any(point['value']==85 for a in result['patterns'] for lane in a.get('automation',[]) for point in lane['points'])
    buses=result['mixer']['inserts']
    bus=next(b for b in buses if b['name']=='Bus & 2')
    assert buses[bus['routes'][0]['to']]['name']=='Bus & 1'


def test_flm_pad_and_audio_package():
    header=b'\0'*264+struct.pack('<d',120)
    name=b'@R@\0Drums\\Snare.wav'
    sample=b'20LS'+chunk(b'PTH1',struct.pack('<H',len(name))+name)+chunk(b'MAIN',bytes(1045))
    rack=b'\0'*4+b'10KR'+chunk(b'RSMP',b'10MS'+bytes(4)+chunk(b'SMPL',sample))
    descriptor=chunk(b'CLHd',struct.pack('<dddI',4,4,0,1))
    clip=struct.pack('<I',64)+b'20LC'+descriptor
    drum=clip+chunk(b'EVN2',struct.pack('<HIdhBBHbB',20,32,.5,0,255,127,32767,1,0))
    lane=chunk(b'DESc',bytes([3])+bytes(19))+chunk(b'CLIP',drum)
    audio=chunk(b'DESc',bytes([2])+bytes(19))+chunk(b'CLIP',clip+chunk(b'CLSm',sample))
    part=b'\0'*4+b'20HC'+chunk(b'CHHD',bytes(1024))+chunk(b'TRKH',lane)+chunk(b'TRKH',audio)
    data=b'10LF'+chunk(b'HEAD',header)+chunk(b'RACK',rack)+chunk(b'CHNL',part)
    with io.BytesIO() as raw:
        with zipfile.ZipFile(raw,'w') as archive:
            archive.writestr('folder/song.flm',data)
            archive.writestr('Drums/snare.WAV',server.demo_wave('snare'))
        p=server.import_source(raw.getvalue(),'song.zip')
    assert [n['start'] for n in p['patterns'][0]['notes']]==[32,48]
    assert p['clips'][1]['kind']=='audio'
    assert len(p['channels'])==2
    assert all(c['sampleData'].startswith('data:audio/wav;base64,') for c in p['channels'])
    assert p['report']['samples']['resolved']==2


def test_local_formats_require_exact_grants(tmp_path):
    projects=[tmp_path/'mobile.flm',tmp_path/'live.ALS']
    for path in projects:
        path.touch()
    assert set(server.local_imports(projects)[server.PROJECT_PATH])=={str(p.resolve()) for p in projects}
    assert not server.local_imports([tmp_path])[server.PROJECT_PATH]


def test_session_stays_in_sync_and_skips_empty_slots():
    midi='<MidiClip><CurrentEnd Value="4"/><Notes><KeyTracks><KeyTrack><MidiKey Value="61"/>' \
         '<Notes><MidiNoteEvent Time="0" Duration="1"/></Notes></KeyTrack></KeyTracks></Notes></MidiClip>'
    slots=''.join('<ClipSlot><ClipSlot><Value>'+clip+'</Value></ClipSlot></ClipSlot>'
                  for clip in [midi,'<MidiClip><CurrentEnd Value="4"/></MidiClip>',midi])
    data=('<Ableton Creator="Ableton Live 12"><LiveSet><MainTrack/><Tracks><MidiTrack><DeviceChain>'
          '<MainSequencer><ClipSlotList>'+slots+'</ClipSlotList></MainSequencer></DeviceChain>'
          '</MidiTrack></Tracks></LiveSet></Ableton>').encode()
    p=server.import_source(data,'session.als')
    assert [clip['start'] for clip in p['clips']]==[0,8*p['ppq']]
    assert 'Session → Playlist × 2' in p['report']['warnings']


def test_return_tracks_by_slot_and_unsupported_wet_gate():
    project=b"""<Ableton Creator="Ableton Live 12"><LiveSet><MainTrack/><Tracks>
    <MidiTrack><DeviceChain><Mixer><Sends>
    <TrackSendHolder Id="1"><Send><Manual Value="0.35"/></Send></TrackSendHolder>
    <TrackSendHolder Id="0"><Send><Manual Value="0.25"/></Send></TrackSendHolder>
    </Sends></Mixer><MainSequencer><ClipTimeable><ArrangerAutomation><Events>
    <MidiClip><CurrentEnd Value="2"/><Notes><KeyTracks><KeyTrack><MidiKey Value="61"/>
    <Notes><MidiNoteEvent Duration="1"/></Notes></KeyTrack></KeyTracks></Notes></MidiClip>
    </Events></ArrangerAutomation></ClipTimeable></MainSequencer></DeviceChain></MidiTrack>
    <ReturnTrack Id="12"><DeviceChain><DeviceChain><Devices><Reverb>
    <DecayTime><Manual Value="2500"/></DecayTime><PreDelay><Manual Value="15"/></PreDelay>
    </Reverb></Devices></DeviceChain></DeviceChain></ReturnTrack>
    <ReturnTrack Id="27"><DeviceChain><DeviceChain><Devices><Delay>
    <DelayLine_TimeL><Manual Value="0.25"/></DelayLine_TimeL>
    <DelayLine_TimeR><Manual Value="0.3"/></DelayLine_TimeR>
    </Delay></Devices></DeviceChain></DeviceChain></ReturnTrack>
    </Tracks></LiveSet></Ableton>"""
    p=server.import_source(project,'sends.als')
    buses=p['mixer']['inserts']
    bus=buses[p['channels'][0]['mixerInsert']]
    assert {s['to']:s['amount'] for s in bus['routes']}=={0:1,1:.25,2:.35}
    reverb=buses[1]['effects'][0]
    assert (reverb['decay'],reverb['predelay'],reverb['dry'])==(2.5,.015,0)
    delay=buses[2]['effects'][0]
    assert delay['delayBeats']==.5 and delay['stereoOffset']==pytest.approx(.05)
    p=server.import_source(project.replace(b'Reverb',b'OtherDevice'),'other.als')
    assert not p['mixer']['inserts'][1]['enabled']


def test_mobile_level_and_pan_events():
    data=mobile()
    def lane(param):
        desc=struct.pack('<iiid',1,0,param,0.)
        points=b''.join(struct.pack('<IdhBBHbB',tick,0,key,178,127,v,0,0)
                        for tick,key,v in [(0,1,0),(64,-1,32768),(128,1,65535)])
        clip=struct.pack('<I',64)+b'20LC'+chunk(b'CLHd',struct.pack('<dddI',8,4,0,1))
        return chunk(b'TRKH',chunk(b'DESc',desc)+chunk(b'CLIP',clip+chunk(b'EVN2',b'\x14\0'+points)))
    before,part=data.split(b'CHNL')
    p=server.import_source(before+chunk(b'CHNL',part[4:]+lane(0)+lane(1)),'controls.flm')
    assert p['report']['automationPoints']==6
    level,pan=[p['patterns'][i]['automation'][0] for i in [1,2]]
    assert level['target']==dict(scope='insert',id=0,parameter='volume')
    assert level['points'][0]['value']==0
    assert 1<level['points'][-1]['value']<=1.25
    assert pan['points'][1]==dict(tick=64,value=32768/65535,curve='linear')
    assert p['clips'][1]['length']==1024 and p['patterns'][1]['length']==512


def module_chunk(kind,mid,values,extra=b'',low=0,high=127):
    state=struct.pack('<II',kind,mid)+chunk(b'ADD1',bytes([0,low,high]))
    state+=chunk(b'PRMS',struct.pack('<%df'%len(values),*values))
    return chunk(b'RMOd',state+chunk(b'CSTM',extra))


def with_modules(*modules):
    before,rest=mobile().split(b'RACK')
    rack,part=rest[4:].split(b'CHNL')
    return before+chunk(b'RACK',rack+b''.join(modules))+b'CHNL'+part


def test_flm_layered_mobile_voices_and_controller():
    m=module_chunk(0,42,[1]+[.5]*43)
    saw=module_chunk(23,43,[0]+[.5]*59)
    gms=module_chunk(2,44,[1]+[.5]*74,struct.pack('<II12x',18,22))
    data=with_modules(m,saw,gms,module_chunk(0,45,[1]*44,low=65))
    before,part=data.split(b'CHNL')
    def lane(mid,param):
        clip=struct.pack('<I',64)+b'20LC'+chunk(b'CLHd',struct.pack('<dddI',8,4,0,1))
        clip+=chunk(b'EVN2',struct.pack('<HIdhBBHbB',20,32,0,1,1,1,65535,0,0))
        return chunk(b'TRKH',chunk(b'DESc',struct.pack('<iiid',1,mid,param,0))+chunk(b'CLIP',clip))
    data=before+chunk(b'CHNL',part[4:]+lane(42,9)+lane(43,0)+lane(44,28)+lane(42,25))
    p=server.import_source(data,'layers.flm')
    assert [n['channel'] for n in p['patterns'][0]['notes']]==[0,1,2]
    assert p['channels'][2]['instrument']['mobilePatch']['waves']==[18,22]
    assert not p['channels'][1]['muted'] and not p['channels'][1]['mobileEnabled']
    controls=[a['target'] for pat in p['patterns'] for a in pat.get('automation',[])]
    assert [(t['id'],t['parameter']) for t in controls]==[(0,'mobileCutoff'),(1,'mobileEnable'),(2,'mobilePitch'),(0,'mobileRelease')]
    assert server.import_source(with_modules(saw),'off.flm')['channels'][0]['muted']
    for bad in [with_modules(module_chunk(0,1,[float('nan')]*44)),with_modules(m,m)]:
        with pytest.raises(ValueError):
            server.import_source(bad,'bad.flm')


def test_flm_directwave_relative_media_and_loop():
    state=[1]+[.5]*33
    state[8:10]=[0,1]
    raw=b'@R@\0Private\\Keys\\Choir.wav'.ljust(1024,b'\0')+struct.pack('<BBBBBffiii16x',60,50,80,40,127,.6,.5,2,110,221)
    data=with_modules(module_chunk(1,3,state,b'10WD'+chunk(b'ZONE',raw)))
    p=server.import_source(data,'mapped.flm')
    assert p['report']['samples']['missingNames']==['Choir.wav']
    assert 'Private' not in json.dumps(p)
    z=p['channels'][0]['sampleMap']['zones'][0]
    assert (z['lowKey'],z['highKey'],z['rootKey'],z['lowVelocity'])==(50,80,60,40)
    assert z['sampleSettings']['loopFrames']==dict(start=110,end=221)
    with io.BytesIO() as raw:
        with zipfile.ZipFile(raw,'w') as archive:
            archive.writestr('folder/song.flm',data)
            archive.writestr('samples/choir.WAV',server.demo_wave('kick'))
        project=server.import_source(raw.getvalue(),'song.zip')
    assert project['channels'][0]['sampleMap']['zones'][0]['sampleData'].startswith('data:audio/')
    assert project['report']['samples']['resolved']==1
