// SPDX-License-Identifier: GPL-3.0-or-later
// Use REA's shipped static decoder/linker directly when the full MCP report
// exceeds its fixed delivery allowance. This output is not MCP Evidence.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const args=process.argv.slice(2);
const option=(key,fallback)=>args.includes(key)?args[args.indexOf(key)+1]:fallback;
const packageRoot=option('--rea-package');
if(!packageRoot) throw Error('Pass --rea-package');
const cache=resolve(option('--cache','.cache/rea-arknights'));
const metadataPath=option('--metadata','D:/YostarGames/Arknights_EN/Arknights_Data/il2cpp_data/Metadata/global-metadata.dat');
const binaryPath=option('--binary','D:/YostarGames/Arknights_EN/GameAssembly.dll');
const load=rel=>import(pathToFileURL(join(packageRoot,rel)));
const {readIl2cppMetadataForLinkingSteps}=await load('dist/il2cpp/Il2cppMetadataFile.js');
const {linkIl2cppBinarySteps}=await load('dist/il2cpp/Il2cppBinaryFile.js');
const consume=gen=>{let next;do{next=gen.next();}while(!next.done);return next.value;};
const metaBytes=await readFile(metadataPath),binaryBytes=await readFile(binaryPath);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
console.log('Decoding IL2CPP metadata for native linking');
const parsed=consume(readIl2cppMetadataForLinkingSteps(metaBytes));
console.log('Linking native method pointers and types');
const linked=consume(linkIl2cppBinarySteps(binaryBytes,parsed.metadata,parsed.link,{}));
const meta=parsed.metadata;
const qualified=index=>{
  const row=meta.types[index];
  return row.declaring_type>=0?`${qualified(row.declaring_type)}+${row.name}`:[row.namespace,row.name].filter(Boolean).join('.');
};
const types=new Map(meta.types.map((t,i)=>[i,qualified(i)]));
const extraTypes=args.flatMap((v,i)=>v==='--extra-type'?[args[i+1]]:[]);
const selected=new Set([...types].filter(([,name])=>extraTypes.includes(name)||name.startsWith('Torappu.Battle.')||name.startsWith('Torappu.FP')||['Torappu.LevelData','Torappu.SkillData','Torappu.SpData','Torappu.CharacterData','Torappu.AttributesData','Torappu.TSMath','Torappu.MathUtil','Torappu.PeriodicTimer','Torappu.PrecisePeriodicTimer'].some(prefix=>name===prefix||name.startsWith(prefix+'+'))).map(([i])=>i));
// v29 method declarations: independently check each token before reading slot/flags.
assert.equal(metaBytes.readUInt32LE(4),29,'Slot extraction currently supports metadata v29');
const methodTable=metaBytes.readUInt32LE(8+5*8);
const parameters=new Map();
meta.parameters.forEach((row,index)=>{if(!parameters.has(row.method))parameters.set(row.method,[]);parameters.get(row.method).push({name:row.name,type:linked.parameter_types[index]?.name??null});});
const methods=[];
for(let index=0;index<meta.methods.length;index++){
  const method=meta.methods[index];
  if(!selected.has(method.declaring_type))continue;
  const methodAt=methodTable+index*32;
  assert.equal(metaBytes.readUInt32LE(methodAt+20),parsed.link.methodTokens[index]);
  methods.push({index,type:types.get(method.declaring_type),name:method.name,token:`0x${parsed.link.methodTokens[index].toString(16)}`,
    slot:metaBytes.readUInt16LE(methodAt+28),flags:`0x${metaBytes.readUInt16LE(methodAt+24).toString(16)}`,
    ...linked.method_addresses[index],returnType:linked.return_types[index]?.name??null,parameters:parameters.get(index)??[]});
}
// Read the field-offset registration through independently checked PE mappings.
// Keep offsets as registered: static/thread-static sentinels and value-type
// header conventions require separate interpretation.
const pe=binaryBytes.readUInt32LE(0x3c),sectionCount=binaryBytes.readUInt16LE(pe+6);
const sectionStart=pe+24+binaryBytes.readUInt16LE(pe+20),mappings=[];
for(let i=0;i<sectionCount;i++){
 const at=sectionStart+i*40;
 mappings.push({rva:binaryBytes.readUInt32LE(at+12),size:binaryBytes.readUInt32LE(at+16),file:binaryBytes.readUInt32LE(at+20)});
}
const offsetOf=(address,length)=>{
 const rva=Number(address-linked.image_base);
 const rows=mappings.filter(s=>rva>=s.rva&&rva+length<=s.rva+s.size);
 assert.equal(rows.length,1,'Unambiguous file-backed PE mapping required');
 return rows[0].file+rva-rows[0].rva;
};
const u32=address=>binaryBytes.readUInt32LE(offsetOf(address,4));
const u64=address=>binaryBytes.readBigUInt64LE(offsetOf(address,8));
const fieldOffsets=new Map();
if(linked.types_field!==null){
 const registration=linked.types_field-48n;
 assert.equal(u32(registration+80n),meta.types.length);
 assert.equal(u32(registration+96n),meta.types.length);
 const offsetsTable=u64(registration+88n),ordinal=new Map();
 for(let i=0;i<meta.fields.length;i++){
  const owner=meta.fields[i].declaring_type;
  const position=ordinal.get(owner)??0;ordinal.set(owner,position+1);
  if(!selected.has(owner)||owner<0)continue;
  const row=u64(offsetsTable+BigInt(owner)*8n);
  if(row!==0n){const address=row+BigInt(position)*4n;fieldOffsets.set(i,{offsetAsRegistered:binaryBytes.readInt32LE(offsetOf(address,4)),registrationSlot:`0x${address.toString(16)}`});}
 }
}
const fieldAttributes=index=>{
 if(linked.types_field===null)return {};
 const type=parsed.link.fieldTypes[index];if(type<0)return {};
 const record=u64(u64(linked.types_field+8n)+BigInt(type)*8n);
 const attrs=u32(record+8n)&0xffff;
 return {attributes:`0x${attrs.toString(16)}`,isStatic:!!(attrs&0x10),isLiteral:!!(attrs&0x40)};
};
const fields=meta.fields.flatMap((f,index)=>selected.has(f.declaring_type)?[{index,type:types.get(f.declaring_type),name:f.name,valueType:linked.field_types[index]?.name??null,...fieldAttributes(index),...fieldOffsets.get(index)}]:[]);
const states={};for(const m of methods)states[m.state]=(states[m.state]??0)+1;
const result={schemaVersion:1,producer:'REA shipped decoder/linker invoked as a library; not MCP Evidence',
  sources:{metadata:{path:metadataPath,sha256:digest(metaBytes)},binary:{path:binaryPath,sha256:digest(binaryBytes)}},
  binary:{format:linked.format,architecture:linked.architecture,imageBase:`0x${linked.image_base.toString(16)}`,
    typesField:linked.types_field===null?null:`0x${linked.types_field.toString(16)}`,typesCount:linked.types_count},
  counts:{methods:methods.length,states,fields:fields.length},
  limitations:['Caller-selected binary/metadata pair; structurally validated linkage is not runtime observation.',
    'Shared addresses can represent folded bodies. No generic-instance collection was requested.',
    'Native addresses are link-image virtual addresses, not runtime ASLR addresses.'],methods,fields};
await mkdir(cache,{recursive:true});
await writeFile(join(cache,'linked-battle-methods.json'),JSON.stringify(result,null,2)+'\n');
const symbols=meta.methods.flatMap((m,index)=>linked.method_addresses[index].state==='code'?[{
 index,address:linked.method_addresses[index].address,type:types.get(m.declaring_type)??null,name:m.name,
 returnType:linked.return_types[index]?.name??null}]:[]);
await writeFile(join(cache,'native-symbols.json'),JSON.stringify(symbols)+'\n');
console.log(JSON.stringify({binary:result.binary,counts:result.counts}));
