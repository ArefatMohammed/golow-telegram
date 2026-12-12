/* window.GolowHostArt: the drawn AI host characters for host.html (Selam's photo and cartoon live in the page).
 * Every drawing shares the same rig, so lip sync and blinking work the same for all of them:
 *   #mouthOpen + #mouthClipShape (ellipses whose ry/cy open the mouth), #lowerLip (moved down), #lids (blink).
 * All characters are invented; none depicts a real person. viewBox 0 0 400 560, like Selam's cartoon. */
(function () {
  "use strict";

  function mouth(y, inside, upper, lower) {
    return '<g transform="translate(200 ' + y + ')">' +
      '<ellipse id="mouthOpen" cx="0" cy="4" rx="21" ry="2" fill="' + inside + '"/>' +
      '<g clip-path="url(#mouthClip)"><rect x="-16" y="-2" width="32" height="7" rx="2" fill="#fbf7ef"/><ellipse cx="0" cy="16" rx="12" ry="7" fill="#c2464c"/></g>' +
      '<path d="M-24 2 Q-12 -8 0 -3 Q12 -8 24 2 Q12 4 0 3 Q-12 4 -24 2 Z" fill="' + upper + '"/>' +
      '<path id="lowerLip" d="M-22 4 Q0 18 22 4 Q0 9 -22 4 Z" fill="' + lower + '"/></g>';
  }
  function eyes(lash) {
    function eye(x) {
      return '<g transform="translate(' + x + ' 202)"><ellipse rx="17" ry="11" fill="#fff"/><circle r="8.5" fill="#3b2314"/><circle r="4.2" fill="#0d0705"/><circle cx="3" cy="-3" r="2.4" fill="#fff"/>' +
        (lash ? '<path d="M-19 -2 Q0 -16 19 -2" stroke="#120a08" stroke-width="3.5" fill="none"/>' : '<path d="M-17 -4 Q0 -13 17 -4" stroke="#120a08" stroke-width="2" fill="none"/>') + "</g>";
    }
    return eye(162) + eye(238);
  }
  function lids(color) {
    return '<g id="lids" opacity="0"><ellipse cx="162" cy="202" rx="18" ry="12" fill="' + color + '"/><ellipse cx="238" cy="202" rx="18" ry="12" fill="' + color + '"/>' +
      '<path d="M144 204 Q162 210 180 204 M220 204 Q238 210 256 204" stroke="#120a08" stroke-width="3" fill="none"/></g>';
  }
  var clip = '<clipPath id="mouthClip"><ellipse id="mouthClipShape" cx="0" cy="4" rx="21" ry="2"/></clipPath>';

  // Abel: a sharp-suited presenter with a short beard.
  function abel(accent) {
    return '<defs><linearGradient id="abSkin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a4a2a"/><stop offset="1" stop-color="#5e3720"/></linearGradient>' +
      '<linearGradient id="abSuit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22305a"/><stop offset="1" stop-color="#0f172a"/></linearGradient>' + clip + "</defs>" +
      '<path d="M24 560 Q34 438 132 408 L170 392 Q200 432 230 392 L268 408 Q366 438 376 560 Z" fill="url(#abSuit)"/>' +
      '<path d="M168 392 L200 474 L232 392 Q200 424 168 392 Z" fill="#f8fafc"/>' +
      '<path d="M190 404 L210 404 L207 424 L193 424 Z" fill="' + accent + '"/><path d="M193 424 L207 424 L214 502 L200 522 L186 502 Z" fill="' + accent + '"/>' +
      '<path d="M168 392 L146 422 L182 476 L198 474 Z M232 392 L254 422 L218 476 L202 474 Z" fill="#0b1222"/>' +
      '<circle cx="270" cy="454" r="11" fill="#f5b81c"/><text x="270" y="459" font-size="13" font-weight="900" text-anchor="middle" fill="#0b0b0f" font-family="Inter,sans-serif">G</text>' +
      '<path d="M170 296 L230 296 L236 396 Q200 416 164 396 Z" fill="url(#abSkin)"/>' +
      '<ellipse cx="114" cy="220" rx="14" ry="22" fill="#6a3f24"/><ellipse cx="286" cy="220" rx="14" ry="22" fill="#6a3f24"/>' +
      '<g id="head"><ellipse cx="200" cy="212" rx="88" ry="106" fill="url(#abSkin)"/>' +
      '<path d="M112 198 Q102 102 200 96 Q298 102 288 198 Q282 150 252 138 Q200 120 148 138 Q118 150 112 198 Z" fill="#15100c"/>' +
      '<path d="M128 150 Q200 92 272 150" stroke="#2c231b" stroke-width="5" fill="none" opacity=".6"/>' +
      '<path d="M140 174 Q160 160 186 168" stroke="#15100c" stroke-width="9" fill="none" stroke-linecap="round"/><path d="M214 168 Q240 160 260 174" stroke="#15100c" stroke-width="9" fill="none" stroke-linecap="round"/>' +
      eyes(false) + lids("#6a3f24") +
      '<path d="M194 212 Q188 244 182 254 Q200 264 218 254 Q212 244 206 212" fill="#4f2d18" opacity=".6"/>' +
      '<path d="M112 230 Q114 320 200 338 Q286 320 288 230 Q278 294 238 306 Q200 294 162 306 Q122 294 112 230 Z" fill="#15100c" opacity=".9"/>' +
      '<path d="M166 272 Q200 256 234 272 Q218 280 200 274 Q182 280 166 272 Z" fill="#15100c"/>' +
      mouth(288, "#3a0f10", "#6e3530", "#86423b") + "</g>";
  }

  // Hana: natural hair with a headband, round glasses and hoop earrings.
  function hana(accent) {
    var curls = "";
    for (var i = 0; i < 22; i++) {
      var a = (i / 22) * Math.PI * 2, r = 150 + (i % 3) * 8;
      curls += '<circle cx="' + (200 + Math.cos(a) * r).toFixed(0) + '" cy="' + (178 + Math.sin(a) * r * 0.86).toFixed(0) + '" r="' + (30 + (i % 4) * 5) + '" fill="#1d130e"/>';
    }
    return '<defs><linearGradient id="hnSkin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a86a3e"/><stop offset="1" stop-color="#8a5430"/></linearGradient>' +
      '<radialGradient id="hnHair" cx=".5" cy=".4" r=".6"><stop offset="0" stop-color="#2e1d14"/><stop offset="1" stop-color="#170e09"/></radialGradient>' + clip + "</defs>" +
      '<ellipse cx="200" cy="178" rx="152" ry="132" fill="url(#hnHair)"/>' + curls +
      '<path d="M22 560 Q30 444 124 414 Q156 402 170 386 Q200 416 230 386 Q244 402 276 414 Q370 444 378 560 Z" fill="' + accent + '"/>' +
      '<path d="M170 386 Q200 416 230 386 Q226 400 200 410 Q174 400 170 386 Z" fill="#fff" opacity=".35"/>' +
      '<path d="M168 296 L232 296 L238 390 Q200 410 162 390 Z" fill="url(#hnSkin)"/>' +
      '<path d="M156 404 Q200 444 244 404" fill="none" stroke="#f5d06b" stroke-width="5"/><circle cx="200" cy="430" r="9" fill="#f5b81c"/>' +
      '<ellipse cx="112" cy="222" rx="14" ry="22" fill="#94592f"/><ellipse cx="288" cy="222" rx="14" ry="22" fill="#94592f"/>' +
      '<circle cx="110" cy="268" r="18" fill="none" stroke="#f5b81c" stroke-width="5"/><circle cx="290" cy="268" r="18" fill="none" stroke="#f5b81c" stroke-width="5"/>' +
      '<g id="head"><ellipse cx="200" cy="215" rx="88" ry="106" fill="url(#hnSkin)"/>' +
      '<path d="M110 176 Q120 92 200 88 Q280 92 290 176 Q262 128 200 126 Q138 128 110 176 Z" fill="url(#hnHair)"/>' +
      '<path d="M114 160 Q200 96 286 160" stroke="' + accent + '" stroke-width="16" fill="none" stroke-linecap="round"/>' +
      '<path d="M142 176 Q160 166 182 172" stroke="#1a0f0a" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M218 172 Q240 166 258 176" stroke="#1a0f0a" stroke-width="5" fill="none" stroke-linecap="round"/>' +
      eyes(true) + lids("#94592f") +
      '<rect x="134" y="182" width="56" height="42" rx="18" fill="rgba(255,255,255,.08)" stroke="#2b2b33" stroke-width="5"/><rect x="210" y="182" width="56" height="42" rx="18" fill="rgba(255,255,255,.08)" stroke="#2b2b33" stroke-width="5"/>' +
      '<path d="M190 200 Q200 192 210 200" stroke="#2b2b33" stroke-width="5" fill="none"/>' +
      '<path d="M196 216 Q192 244 186 252 Q200 260 214 252 Q208 244 204 216" fill="#6e4224" opacity=".5"/>' +
      '<ellipse cx="142" cy="252" rx="18" ry="10" fill="#e07a6a" opacity=".25"/><ellipse cx="258" cy="252" rx="18" ry="10" fill="#e07a6a" opacity=".25"/>' +
      mouth(284, "#4a1414", "#a83e4a", "#bf4f5b") + "</g>";
  }

  // GOLO: GOLOW's gold robot mascot. The mouth is a glowing light that grows with the voice.
  function golo(accent) {
    return '<defs><linearGradient id="gGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe28a"/><stop offset=".5" stop-color="#ffb800"/><stop offset="1" stop-color="#c27a00"/></linearGradient>' +
      '<filter id="gGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      clip + "</defs>" +
      '<rect x="70" y="402" width="260" height="190" rx="70" fill="url(#gGold)" stroke="#8a5600" stroke-width="5"/>' +
      '<circle cx="200" cy="480" r="46" fill="#0b1020" stroke="#8a5600" stroke-width="5"/><text x="200" y="500" font-size="56" font-weight="900" text-anchor="middle" fill="' + accent + '" filter="url(#gGlow)" font-family="Inter,sans-serif">G</text>' +
      '<rect x="176" y="330" width="48" height="80" rx="14" fill="#5a3a00"/>' +
      '<line x1="200" y1="96" x2="200" y2="44" stroke="#8a5600" stroke-width="8" stroke-linecap="round"/><circle class="antenna" cx="200" cy="38" r="15" fill="' + accent + '" filter="url(#gGlow)"/>' +
      '<circle cx="86" cy="214" r="28" fill="#c27a00" stroke="#8a5600" stroke-width="5"/><circle cx="86" cy="214" r="12" fill="' + accent + '" opacity=".8"/>' +
      '<circle cx="314" cy="214" r="28" fill="#c27a00" stroke="#8a5600" stroke-width="5"/><circle cx="314" cy="214" r="12" fill="' + accent + '" opacity=".8"/>' +
      '<g id="head"><rect x="92" y="92" width="216" height="244" rx="76" fill="url(#gGold)" stroke="#8a5600" stroke-width="6"/>' +
      '<rect x="116" y="152" width="168" height="100" rx="42" fill="#0b1020"/>' +
      '<circle cx="162" cy="202" r="17" fill="' + accent + '" filter="url(#gGlow)"/><circle cx="238" cy="202" r="17" fill="' + accent + '" filter="url(#gGlow)"/>' +
      '<circle cx="167" cy="196" r="5" fill="#fff" opacity=".9"/><circle cx="243" cy="196" r="5" fill="#fff" opacity=".9"/>' +
      '<g id="lids" opacity="0"><rect x="140" y="180" width="46" height="44" fill="#0b1020"/><rect x="214" y="180" width="46" height="44" fill="#0b1020"/>' +
      '<path d="M144 204 H182 M218 204 H256" stroke="' + accent + '" stroke-width="4"/></g>' +
      '<circle cx="128" cy="276" r="10" fill="#ff7a59" opacity=".55"/><circle cx="272" cy="276" r="10" fill="#ff7a59" opacity=".55"/>' +
      '<g transform="translate(200 286)"><rect x="-44" y="-10" width="88" height="30" rx="15" fill="#0b1020"/>' +
      '<ellipse id="mouthOpen" cx="0" cy="4" rx="21" ry="2" fill="' + accent + '" filter="url(#gGlow)"/>' +
      '<g clip-path="url(#mouthClip)"><rect x="-30" y="-12" width="60" height="40" fill="' + accent + '" opacity=".35"/></g>' +
      '<rect id="lowerLip" x="-30" y="3" width="60" height="3" rx="1.5" fill="' + accent + '" opacity=".9"/></g></g>';
  }

  window.GolowHostArt = {
    kinds: ["abel", "hana", "golo"],
    svg: function (kind, accent) {
      var a = /^#[0-9a-f]{3,8}$/i.test(accent || "") ? accent : "#f5b81c";
      return kind === "abel" ? abel(a) : kind === "hana" ? hana(a) : kind === "golo" ? golo(a) : null;
    }
  };
})();
