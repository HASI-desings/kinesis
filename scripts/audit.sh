#!/bin/bash
# KINESIS full audit. Each check prints PASS/FAIL with a reason.
cd /home/user/kinesis
K="node bin/kinesis.mjs"
O=out/audit; rm -rf $O; mkdir -p $O
pass=0; fail=0
ok(){ echo "PASS  $1"; pass=$((pass+1)); }
no(){ echo "FAIL  $1  :: $2"; fail=$((fail+1)); }
run(){ local name="$1"; shift; local log=$O/$(echo "$name"|tr ' /:' '___').log; if "$@" >$log 2>&1; then ok "$name"; else no "$name" "$(tail -3 $log | tr '\n' ' ')"; fi; }

echo "== static"
run "typecheck (tsc)" npx tsc --noEmit -p .
run "unit tests" npx vitest run tests/unit

echo "== per-scene commands"
for s in smoke layers shapes text effects motion camera; do
  f=tests/scenes/$s.ts
  run "lint $s" $K lint $f
  run "inspect --json $s" bash -c "$K inspect $f --frame 30 --json | node -e 'JSON.parse(require(\"fs\").readFileSync(0))'"
  run "still $s" $K still $f --frame 30 --out $O/still-$s.png
  run "contact $s" $K contact $f --count 12 --out $O/contact-$s.png
done
run "lint bad.ts exits 1 with findings" bash -c "! $K lint tests/scenes/bad.ts --json > $O/bad.json; node -e 'const j=JSON.parse(require(\"fs\").readFileSync(\"$O/bad.json\"));const a=j.issues??j.findings??j;if(!(a.length>=5))process.exit(1);if(!a.every(x=>x.site&&x.fix))process.exit(2)'"
run "strip" $K strip tests/scenes/motion.ts --from 0 --to 30 --out $O/strip.png
run "graph" bash -c "$K graph tests/scenes/motion.ts --layer \$($K inspect tests/scenes/motion.ts --json | node -e 'const j=JSON.parse(require(\"fs\").readFileSync(0));console.log((j.layers??j)[1].name)') --prop position --out $O/graph.png"
run "format override 9:16 still" $K still tests/scenes/text.ts --frame 30 --format 9:16 --out $O/still-916.png

echo "== encoders"
run "render mp4 draft" $K render tests/scenes/smoke.ts --out $O/r.mp4 --quality draft
run "render mp4 high" $K render tests/scenes/smoke.ts --out $O/rh.mp4 --quality high
run "render mov prores alpha" $K render tests/scenes/smoke.ts --out $O/r.mov --transparent --quality draft
run "render webm alpha" $K render tests/scenes/smoke.ts --out $O/r.webm --transparent --quality draft
run "render gif" $K render tests/scenes/smoke.ts --out $O/r.gif --quality draft
run "render png seq" $K render tests/scenes/smoke.ts --out $O/seq/ --quality draft
probe(){ ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,pix_fmt,width,height,nb_read_frames -count_frames -of csv=p=0 "$1"; }
for f in r.mp4 rh.mp4 r.mov r.webm r.gif; do echo "      probe $f: $(probe $O/$f 2>&1)"; done
run "mp4 is h264" bash -c "probe(){ ffprobe -v error -select_streams v:0 -show_entries stream=codec_name -of csv=p=0 \$1; }; [ \"\$(probe $O/r.mp4)\" = h264 ]"
run "mov has alpha (yuva444p)" bash -c "ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,pix_fmt -of csv=p=0 $O/r.mov | grep -q 'prores,yuva444p'"
run "webm has alpha" bash -c "ffprobe -v error -select_streams v:0 -show_entries stream_tags=alpha_mode -of csv=p=0 $O/r.webm | grep -q 1"
run "png seq frame count" bash -c "[ \$(ls $O/seq | wc -l) -gt 10 ]"

echo "== determinism"
run "seek determinism (alone vs sequential)" npx tsx scripts/determinism.mts tests/scenes/effects.ts 45
run "render twice identical" bash -c "$K render tests/scenes/shapes.ts --out $O/d1/ >/dev/null && $K render tests/scenes/shapes.ts --out $O/d2/ >/dev/null && diff <(cd $O/d1 && md5sum *) <(cd $O/d2 && md5sum *)"
run "workers 1 vs 4 identical" bash -c "$K render tests/scenes/shapes.ts --out $O/w4/ --workers 4 >/dev/null && diff <(cd $O/d1 && md5sum *) <(cd $O/w4 && md5sum *)"

echo "== performance"
t0=$(date +%s.%N); run "10s 1080p30 draft render" $K render .kinesis-cache/audit/speed.ts --out $O/speed.mp4 --quality draft --workers 4; t1=$(date +%s.%N)
sp=$(echo "$t1-$t0"|bc); echo "      took ${sp}s (target < 60s)"
run "speed target < 60s" bash -c "[ \$(echo '$sp < 60'|bc) = 1 ]"

echo "== audio"
run "audio beat-sync scene" $K contact .kinesis-cache/audit/audio.ts --count 12 --out $O/contact-audio.png

echo "== library"
run "presets list" bash -c "$K presets --json | node -e 'const j=JSON.parse(require(\"fs\").readFileSync(0));console.log(j.length);if(j.length<30)process.exit(1)'"
run "styles list" bash -c "$K styles --json | node -e 'const j=JSON.parse(require(\"fs\").readFileSync(0));if(j.length<6)process.exit(1)'"
run "new (starter)" bash -c "$K new a1 --dir .kinesis-cache/audit --force && $K lint .kinesis-cache/audit/a1.ts"
run "new (preset+style+format)" bash -c "$K new a2 --preset titleCinematic --style neon --format 1:1 --dir .kinesis-cache/audit --force && $K lint .kinesis-cache/audit/a2.ts"

echo "== preview server"
pvtest(){ $K preview tests/scenes/smoke.ts --port 4199 --no-open > $O/pv.log 2>&1 & local pid=$!; for i in $(seq 40); do curl -sf localhost:4199/meta >/dev/null && break; sleep 0.5; done; curl -sf localhost:4199/player | grep -q seek && curl -sf localhost:4199/meta | grep -q fps; local r=$?; kill $pid; return $r; }
run "preview serves /player and /meta" pvtest
run "lint audio scene (soundtrack loaded)" $K lint .kinesis-cache/audit/audio.ts
run "bad circle() arg fails loudly" bash -c "printf \"import { comp, circle } from 'kinesis';\\nexport default comp({ duration: '1s' }, (c) => { c.shape({ shapes: [circle({ radiu: 5 } as any)] }); });\\n\" > .kinesis-cache/audit/badc.ts; $K lint .kinesis-cache/audit/badc.ts | grep -q E_SHAPE"

echo "== agent tooling"
run "mcp server" timeout 5 bash -c "echo '{}' | $K mcp"
run "showcase (lint + contact for all examples)" timeout 600 $K showcase
run "examples/ has 10 scenes" bash -c "[ \$(ls examples/*.ts 2>/dev/null | wc -l) -ge 10 ]"
run "golden tests" bash -c "[ \$(ls tests/golden | wc -l) -gt 0 ]"
run "CLAUDE.md exists" test -f CLAUDE.md
echo "== TOTAL pass=$pass fail=$fail"
