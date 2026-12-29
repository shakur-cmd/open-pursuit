import { expect, test } from "bun:test";
import { buildDigestHtml, shouldNotify, triageCandidates } from "../src/lib/notify";
const opp = (title, aiSummary, score=70) => ({title, aiSummary, fitScore:score, url:"https://example.com/notice", responseDeadline:new Date("2026-10-01"), agency:"Agency"});
const result = (items) => ({org:{name:"Test"}, searchesRun:19,fetched:830,errors:[],newMatches:items,amended:[],upcomingDeadlines:[]});
test("rejected opportunities do not create an email or a deadline alert",()=>{
 const r=result([opp("Snow","Physical services. Skip; outside capabilities.")]); r.upcomingDeadlines=r.newMatches;
 const d=buildDigestHtml([r]); expect(d.notable).toBe(false); expect(d.html).not.toContain("Snow");
});
test("the email contains at most three ranked recommendations and no contradictory score boilerplate",()=>{
 const r=result([1,2,3,4].map(i=>({...opp("Option "+i,"Custom website support. Review the notice scope.",60+i),scoreBreakdown:{emailDecision:"review"}})));
 const d=buildDigestHtml([r]); expect(d.html).toContain("Option 4"); expect(d.html).not.toContain("Option 1"); expect(d.html).not.toContain("/100");
});
test("a completed workspace is notable even with no new matches",()=>{
 expect(buildDigestHtml([result([])],"<p>Workspace ready</p>").notable).toBe(true);
});
test("only an explicit review decision can recommend an opportunity",()=>{
 const r=result([{...opp("Eligible","We pass eligibility requirements."),scoreBreakdown:{emailDecision:"review"}}, {...opp("Excluded","Not eligible; do not pursue."),scoreBreakdown:{emailDecision:"skip"}}, opp("Unknown","Sounds promising")]);
 const d=buildDigestHtml([r]); expect(d.html).toContain("Eligible"); expect(d.html).not.toContain("Excluded"); expect(d.html).not.toContain("Unknown");
});

test("invalid notification time cannot suppress forever; unchanged results wait a week",()=>{
 const now=new Date("2026-09-08T12:00:00Z");
 expect(shouldNotify("same",{fingerprint:"same",at:"invalid"},now)).toBe(true);
 expect(shouldNotify("same",{fingerprint:"same",at:"2026-09-07T12:00:00Z"},now)).toBe(false);
 expect(shouldNotify("same",{fingerprint:"same",at:"2026-09-01T12:00:00Z"},now)).toBe(true);
});
test("rejected count changes do not change a coverage-error report",()=>{
 const a=result([]);a.errors=["VendorNet 404"];
 const b=result([opp("Reject","Skip")]);b.errors=a.errors;
 expect(buildDigestHtml([a])).toEqual(buildDigestHtml([b]));
});

test("discovery volume cannot crowd urgent deadlines out of the triage budget",()=>{
 const fresh=Array.from({length:30},(_,i)=>({id:"new"+i,responseDeadline:null}));
 const urgent={id:"urgent",responseDeadline:new Date("2026-09-09")};
 expect(triageCandidates(fresh,[urgent]).slice(0,25)).toContain(urgent);
});

test("analyst wording drift stays quiet but an approaching deadline changes the notification",()=>{
 const o={...opp("Useful","Review scope A"),scoreBreakdown:{emailDecision:"review"}};
 const d=buildDigestHtml([result([o])],"",new Date("2026-09-08"));
 const revised=buildDigestHtml([result([{...o,aiSummary:"Review scope B"}])],"",new Date("2026-09-09"));
 expect(d.notificationKey).toBe(revised.notificationKey);
 expect(d.notificationKey).not.toBe(buildDigestHtml([result([o])],"",new Date("2026-09-30T12:00:00Z")).notificationKey);
});
