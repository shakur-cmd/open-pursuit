import {test,expect} from "bun:test";
import {computeDeal} from "../src/lib/deal-math";
import * as ai from "../src/lib/proposal-ai";
import * as llm from "../src/lib/llm";

test("quotes replace only their own subcontractor lines",()=>{
 const lines=["a","b",null].map(subcontractorId=>({kind:"subcontractor",amount:50,subcontractorId}));
 const deal=computeDeal({lines,quotes:[{status:"selected",amount:80,subcontractorId:"a"}],diligence:[]});
 expect(deal.subCost).toBe(180);
 expect(deal.baseCost).toBe(180);
});
test("compliance needs one verdict per requirement and sees late text",()=>{
 const row={index:1,verdict:"partial",note:"x"};
 expect(ai.sectionsContext([{content:"x".repeat(6100)+"tail"}])).toContain("tail");
 expect(()=>ai.checkedVerdicts([row],2)).toThrow();
 expect(()=>ai.checkedVerdicts([row,row],2)).toThrow();
 expect(ai.checkedVerdicts([row],1)).toEqual([row]);
});
test("a masked key cannot move to another endpoint",()=>{
 const cfg={provider:"openai-compatible",baseUrl:"https://openrouter.ai/api/v1",apiKey:"fixture"};
 expect(()=>llm.retainedKey(cfg,cfg.provider,"https://example.org")).toThrow();
 expect(()=>llm.retainedKey(cfg,"anthropic","")).toThrow();
 expect(llm.retainedKey(cfg,cfg.provider,cfg.baseUrl)).toBe("fixture");
});

import { middleware } from "../src/middleware";
import { pastDue } from "../src/lib/due-date";
test("only loopback hosts can reach the workspace",()=>{
 for(const host of ["localhost:3000","127.0.0.1","[::1]:3000","localhost.example","example.com",""]){
   const res = middleware({headers:new Headers({host})});
   expect(res.status).toBe(["localhost:3000","127.0.0.1","[::1]:3000"].includes(host)?200:403);
 }
});
test("date-only deadlines include the full local due date",()=>{
 expect(pastDue("2026-12-29",new Date(2026,11,29,23,59))).toBe(false);
 expect(pastDue("2026-12-29",new Date(2026,11,30))).toBe(true);
});
