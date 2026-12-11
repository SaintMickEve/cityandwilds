<?php
/**
 * City and Wilds Info - single page app shell.
 * A fan site based on the Labyrinthe City and Wilds game.
 */
declare(strict_types=1);
define('CW_APP', true);
require __DIR__ . '/lib/bootstrap.php';

cw_session_start();
$csrf = cw_csrf_token();
cw_security_headers();
header('Content-Type: text/html; charset=utf-8');
// Always fetch the latest page so new sections and asset versions appear straight away.
header('Cache-Control: no-cache, no-store, must-revalidate');
header('Pragma: no-cache');
header('Expires: 0');
$v = '1.9.6';
$e = static fn(string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
?><!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>City and Wilds Info</title>
<meta name="description" content="A fan site based on the Labyrinthe City and Wilds Game: rules wiki, character and turn forms, and a guide to your character sheet.">
<meta name="csrf-token" content="<?= $e($csrf) ?>">
<meta name="theme-color" content="#7a1717">
<link rel="icon" href="assets/img/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Alegreya+SC:wght@500;700;800&family=Alegreya:ital,wght@0,400;0,500;0,700;0,800;1,400;1,500&family=Grenze:wght@500;600;700&display=swap">
<link rel="stylesheet" href="assets/css/style.css?v=<?= $v ?>">
<script src="assets/vendor/purify-3.4.14.min.js" defer></script>
<script src="assets/vendor/floating-ui.core-1.8.0.umd.min.js" defer></script>
<script src="assets/vendor/floating-ui.dom-1.8.0.umd.min.js" defer></script>
<script src="assets/js/app.js?v=<?= $v ?>" data-v="<?= $v ?>" defer></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-head">
  <div class="wrap head-inner">
    <a class="brand" href="#/" aria-label="City and Wilds Info – home">
      <svg class="brand-crest" aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-crest"></use></svg>
      <span class="brand-text">
        <span class="brand-title">City and Wilds Info</span>
        <span class="brand-sub">A fan site based on the Labyrinthe City and Wilds Game</span>
      </span>
    </a>
    <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav">
      <svg aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-menu"></use></svg><span class="sr">Menu</span>
    </button>
  </div>
  <nav id="site-nav" class="site-nav" aria-label="Sections">
    <ul class="wrap">
      <li><a href="#/wiki" data-sec="wiki"><svg aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-tome"></use></svg><span><b>1.</b> Basic Rules</span></a></li>
      <li><a href="#/character" data-sec="character"><svg aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-helm"></use></svg><span><b>2.</b> Start your character</span></a></li>
      <li><a href="#/resources" data-sec="resources"><svg aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-pouch"></use></svg><span><b>3.</b> Your starting spend</span></a></li>
      <li><a href="#/turn" data-sec="turn"><svg aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-scroll"></use></svg><span><b>4.</b> Submit your turn</span></a></li>
      <li><a href="#/sheet" data-sec="sheet"><svg aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-lens"></use></svg><span><b>5.</b> Understanding your character sheet</span></a></li>
      <li class="nav-break" aria-hidden="true"></li>
      <li><a href="#/base" data-sec="base"><svg aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-build"></use></svg><span><b>6.</b> Base Calculator</span></a></li>
      <li><a href="#/wilds" data-sec="wilds"><svg aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-map"></use></svg><span><b>7.</b> The Wilds</span></a></li>
      <li><a href="#/ocean" data-sec="ocean"><svg aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-ship"></use></svg><span><b>8.</b> The Ocean</span></a></li>
      <li><a href="#/nonstandard" data-sec="nonstandard"><svg aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-quill"></use></svg><span><b>9.</b> Non-Standards</span></a></li>
    </ul>
  </nav>
</header>
<main id="main" class="wrap" tabindex="-1">
  <noscript><div class="panel"><p>This site needs JavaScript switched on to show the rules wiki and forms.</p></div></noscript>
  <div class="loading" role="status">Unfurling the scrolls&hellip;</div>
</main>
<footer class="site-foot">
  <div class="wrap">
    <svg class="foot-crest" aria-hidden="true"><use href="assets/img/icons.svg?v=<?= $v ?>#i-crest"></use></svg>
    <p>For more information and all copyright please visit <a href="https://www.labyrinthe.co.uk" rel="noopener" target="_blank">labyrinthe.co.uk</a>. This site holds no copyright claims and is a complement to the publications created by Labyrinthe</p>
  </div>
</footer>
<div id="toast" class="toast" role="status" aria-live="polite" hidden></div>
</body>
</html>
