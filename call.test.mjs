import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './room.mjs';
test('Each stream targets the listener',()=>{
  for(const language of ['gu','hi','en']){
    const gen=setup(language,false).setup.generationConfig;
    assert.equal(gen.translationConfig.targetLanguageCode,language);
    assert.equal(gen.translationConfig.echoTargetLanguage,false);
    assert.equal(gen.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,'Kore');
    assert.equal(setup(language,true).setup.generationConfig.speechConfig,undefined)
  }
  assert.throws(()=>setup('bad',false))
})
