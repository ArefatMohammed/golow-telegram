/* window.GolowHostArt: drawn AI host characters for host.html (the photos and Selam's cartoon live in the page).
 * Every drawing shares the same rig, so lip sync and blinking work the same for all of them:
 *   #mouthOpen + #mouthClipShape (ellipses whose ry/cy open the mouth), #lowerLip (moved down), #lids (blink).
 * Only GOLO (the robot mascot) is drawn here; the human hosts are AI-generated photos (characters.py). viewBox 0 0 400 560, like Selam's cartoon. */
(function () {
  "use strict";

  var clip = '<clipPath id="mouthClip"><ellipse id="mouthClipShape" cx="0" cy="4" rx="21" ry="2"/></clipPath>';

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
    kinds: ["golo"],
    svg: function (kind, accent) {
      var a = /^#[0-9a-f]{3,8}$/i.test(accent || "") ? accent : "#f5b81c";
      return kind === "golo" ? golo(a) : null;
    }
  };
})();
