import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import * as T from 'three';
// Compile only the pure animation modules to a temporary ESM directory. This
// keeps the checks runnable with the repository's existing Node/TS dependencies.
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'motion-tests-'));
const modules=['rig','presets','motion-data','retarget','demo'];
try {
 for(const name of modules){
  const source=fs.readFileSync(`src/lib/skeletal-animation/${name}.ts`,'utf8');
  let code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
  code=code.replace(/from (["'])([^"']+)\1/g,(_match,quote,specifier)=>{
   const resolved=specifier.startsWith('./')?pathToFileURL(path.join(temporary,specifier.slice(2)+'.mjs')).href:specifier.endsWith('.json')?pathToFileURL(path.resolve('public/skeletal-animation/motions/library.json')).href:import.meta.resolve(specifier);
   return `from ${quote}${resolved}${quote}${specifier.endsWith('.json')?' with {type:"json"}':''}`;
  });
  fs.writeFileSync(path.join(temporary,name+'.mjs'),code);
 }
 const {autoMap}=await import(pathToFileURL(path.join(temporary,'rig.mjs')));
 const {PRESETS}=await import(pathToFileURL(path.join(temporary,'presets.mjs')));
 const {LIBRARY,MotionData}=await import(pathToFileURL(path.join(temporary,'motion-data.mjs')));
 const {HumanoidRetargeter,solveTwoBoneIK}=await import(pathToFileURL(path.join(temporary,'retarget.mjs')));
 const {createDemo}=await import(pathToFileURL(path.join(temporary,'demo.mjs')));
 for(const names of [
  ['Hips','Spine','Spine2','Neck','Head','LeftArm','LeftForeArm','LeftHand','RightArm','RightForeArm','RightHand','LeftUpLeg','LeftLeg','LeftFoot','RightUpLeg','RightLeg','RightFoot'].map(n=>'mixamorig:'+n),
  ['pelvis','spine_01','spine_03','neck_01','Head','upperarm_l','lowerarm_l','hand_l','upperarm_r','lowerarm_r','hand_r','thigh_l','calf_l','foot_l','thigh_r','calf_r','foot_r'],
  ['hips','spine','chest','neck','head','upperarm.l','lowerarm.l','hand.l','upperarm.r','lowerarm.r','hand.r','upperleg.l','lowerleg.l','foot.l','upperleg.r','lowerleg.r','foot.r']
 ])assert.equal(Object.keys(autoMap(names)).length,17,'17 human roles should map without left/right collisions');
 const data=new Map();for(const [id,descriptor]of Object.entries(LIBRARY.clips)){const b=fs.readFileSync('public/skeletal-animation/motions/'+descriptor.file);const clip=new MotionData(descriptor,b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));data.set(id,clip);for(const phase of [0,.17,.5,.9,1])for(const joint of clip.rig.joints){const q=clip.rotation(joint.role,phase);assert(Math.abs(q.length()-1)<1e-5);assert(q.toArray().every(Number.isFinite));}}
 assert.equal(new Set(PRESETS.map(p=>p.id)).size,PRESETS.length);
 assert.notEqual(PRESETS.find(p=>p.id==='bow-draw').asset,PRESETS.find(p=>p.id==='bow-release').asset);
 assert.notEqual(PRESETS.find(p=>p.id==='axe').asset,PRESETS.find(p=>p.id==='hammer').asset);
 const target=createDemo(),bones=[];target.traverse(o=>{if(o.isBone)bones.push(o)});target.rotation.y=Math.PI;target.scale.setScalar(.01);target.updateMatrixWorld(true);
 const rest=bones.map(b=>({b,q:b.quaternion.clone(),p:b.position.clone()}));const mapping=autoMap(bones.map(b=>b.name));
 const frame=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI);
 const retarget=new HumanoidRetargeter(target,bones,mapping,frame);const idle=data.get(PRESETS.find(p=>p.id==='idle').asset);
 let tested=0;
 for(const preset of PRESETS){if(preset.id==='rest')continue;for(const mirror of [false,true])for(const phase of [0,.18,.5,.85,1]){
  for(const {b,q,p}of rest){b.quaternion.copy(q);b.position.copy(p)}target.updateMatrixWorld(true);
  retarget.apply(data.get(preset.asset),phase,{preset:preset.id,mirror,strength:1,footIK:true,rootMotion:false},idle);
  for(const {b,p}of rest){assert(b.quaternion.toArray().every(Number.isFinite),preset.id+' has invalid rotations');assert(Math.abs(b.quaternion.length()-1)<1e-4);if(b.name!=='Hips')assert(b.position.distanceTo(p)<1e-8,'Retargeting must preserve target limb lengths');}tested++;
 }}
 // IK must reach a valid target and preserve the limb's lengths.
 const root=new T.Group(),a=new T.Bone(),b=new T.Bone(),c=new T.Bone();root.add(a);a.add(b);b.add(c);b.position.y=-1;c.position.y=-1;root.updateMatrixWorld(true);
 const goal=new T.Vector3(.4,-1.5,.2);solveTwoBoneIK(a,b,c,goal,new T.Vector3(0,-.5,1));assert(c.getWorldPosition(new T.Vector3()).distanceTo(goal)<1e-5);
 // Default modes are suitable for a game state machine.
 for(const id of ['punch','axe','hammer','sword','bow-release','jump','vault'])assert.equal(PRESETS.find(p=>p.id===id).mode,'once');
 for(const id of ['bow-draw','sit-floor','sit-chair','squat','death'])assert.equal(PRESETS.find(p=>p.id===id).mode,'hold');
 console.log(`PASS: ${PRESETS.length} presets, ${data.size} assets, ${tested} retargeted poses, 3 naming conventions, mirrored poses, preserved limb lengths and analytic IK.`);
} finally {fs.rmSync(temporary,{recursive:true,force:true});}
