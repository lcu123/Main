/* Zest Job Map: loads the map only when it scrolls into view, and sends GA4 events for card, pin and quote clicks. No jQuery. */
(function () {
	'use strict';
	var cfg = window.ZJM || {};

	function track(name, params) {
		if (typeof window.gtag === 'function') {
			window.gtag('event', name, params);
		} else if (window.dataLayer && window.dataLayer.push) {
			window.dataLayer.push(Object.assign({ event: name }, params));
		}
	}

	function jobOf(el) {
		var card = el.closest ? el.closest('.zjm-card') : null;
		return card ? card.id.replace('job-', '') : '';
	}

	document.addEventListener('click', function (e) {
		var el = e.target.closest ? e.target.closest('[data-zjm-ev]') : null;
		if (el) {
			track('zjm_' + el.getAttribute('data-zjm-ev'), { job_id: jobOf(el) });
		}
	});

	function openJob(hash) {
		var m = /^#job-(\d+)$/.exec(hash || '');
		var card = m && document.getElementById('job-' + m[1]);
		if (!card) { return false; }
		var d = card.querySelector('details');
		if (d) { d.open = true; }
		card.scrollIntoView({ behavior: 'smooth', block: 'start' });
		return true;
	}
	if (location.hash) { openJob(location.hash); }

	var maps = document.querySelectorAll('[data-zjm-pins]');
	if (!maps.length) { return; }

	var loading = null;
	function load(tag, url) {
		return new Promise(function (ok, fail) {
			var el = document.createElement(tag);
			if (tag === 'link') { el.rel = 'stylesheet'; el.href = url; } else { el.src = url; el.async = false; }
			el.onload = ok; el.onerror = fail;
			document.head.appendChild(el);
		});
	}
	function leaflet() {
		if (!loading) {
			var base = cfg.leaflet, v = '?ver=' + cfg.ver;
			loading = Promise.all([
				load('link', base + 'leaflet.css' + v),
				load('link', base + 'MarkerCluster.css' + v),
				load('link', base + 'MarkerCluster.Default.css' + v),
				load('script', base + 'leaflet.js' + v)
			]).then(function () { return load('script', base + 'leaflet.markercluster.js' + v); });
		}
		return loading;
	}

	function text(tag, value) {
		var el = document.createElement(tag);
		el.textContent = value;
		return el;
	}

	function draw(box) {
		var pins = [];
		try { pins = JSON.parse(box.getAttribute('data-zjm-pins')) || []; } catch (err) { return; }
		var L = window.L;
		L.Icon.Default.imagePath = cfg.leaflet + 'images/';
		var map = L.map(box, { scrollWheelZoom: false, tap: false });
		L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
			maxZoom: 15, // never zoom close enough to pick out a house; the pins are blurred anyway
			attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
		}).addTo(map);
		var group = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 50 });
		var bounds = [];
		pins.forEach(function (p) {
			var pop = document.createElement('div');
			pop.className = 'zjm-pop';
			if (p.img) {
				var img = document.createElement('img');
				img.src = p.img; img.alt = ''; img.width = 64; img.height = 48;
				pop.appendChild(img);
			}
			var info = document.createElement('div');
			var a = document.createElement('a');
			a.href = p.url;
			a.appendChild(text('strong', p.title));
			a.addEventListener('click', function (e) {
				track('zjm_pin_open', { job_id: String(p.id) });
				if (p.url.charAt(0) === '#' && openJob(p.url)) { e.preventDefault(); map.closePopup(); }
			});
			info.appendChild(a);
			info.appendChild(text('span', p.date + ' · ' + p.area));
			pop.appendChild(info);
			var marker = L.marker([p.lat, p.lng], { title: p.title, alt: p.title }).bindPopup(pop);
			marker.on('click', function () { track('zjm_pin', { job_id: String(p.id) }); });
			group.addLayer(marker);
			bounds.push([p.lat, p.lng]);
		});
		map.addLayer(group);
		if (bounds.length) { map.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 }); }
		var wait = box.querySelector('.zjm-map-wait');
		if (wait) { wait.style.display = 'none'; }
	}

	function start(box) {
		leaflet().then(function () { draw(box); }).catch(function () { /* map stays as its text line; cards still work */ });
	}

	if ('IntersectionObserver' in window) {
		var io = new IntersectionObserver(function (entries) {
			entries.forEach(function (en) {
				if (en.isIntersecting) { io.unobserve(en.target); start(en.target); }
			});
		}, { rootMargin: '300px' });
		Array.prototype.forEach.call(maps, function (m) { io.observe(m); });
	} else {
		Array.prototype.forEach.call(maps, start);
	}
})();
