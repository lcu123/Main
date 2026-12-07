<?php
/**
 * Plain PHP checks for the parts that need no WordPress: map blur, FieldRoutes encoding, service mapping, address check.
 * Run: php tests/run.php
 */

define( 'ABSPATH', __DIR__ );
define( 'DAY_IN_SECONDS', 86400 );

// Small stand-ins for the WordPress calls these classes make.
$GLOBALS['zjm_options'] = array();
function get_option( $k, $d = false ) { return array_key_exists( $k, $GLOBALS['zjm_options'] ) ? $GLOBALS['zjm_options'][ $k ] : $d; }
function update_option( $k, $v ) { $GLOBALS['zjm_options'][ $k ] = $v; return true; }
function add_option( $k, $v ) { $GLOBALS['zjm_options'][ $k ] = $v; return true; }
function wp_json_encode( $v ) { return json_encode( $v ); }

require __DIR__ . '/../includes/class-zjm-settings.php';
require __DIR__ . '/../includes/class-zjm-privacy.php';
require __DIR__ . '/../includes/class-zjm-fr-client.php';
require __DIR__ . '/../includes/class-zjm-stats.php';
define( 'ZJM_CRON_HOOK', 'zjm_pull' );
require __DIR__ . '/../includes/class-zjm-gbp.php';

$fails = 0;
function ok( $cond, $what ) {
	global $fails;
	if ( ! $cond ) {
		$fails++;
		echo "FAIL: $what\n";
	}
}

// Blur: never closer than the minimum, stays near, same job same point, different jobs differ.
$homes = array( array( 38.7907, -121.2358 ), array( 38.5816, -121.4944 ), array( 38.6780, -121.1761 ), array( 38.4088, -121.3716 ) );
for ( $i = 0; $i < 2000; $i++ ) {
	$h   = $homes[ $i % 4 ];
	$lat = $h[0] + ( ( $i * 7919 ) % 1000 ) / 20000;
	$lng = $h[1] + ( ( $i * 104729 ) % 1000 ) / 20000;
	list( $a, $b ) = ZJM_Privacy::blur( $lat, $lng, "appt-$i", 0.5, 0.25 );
	$d = ZJM_Privacy::miles( $lat, $lng, $a, $b );
	ok( $d >= 0.25 - 0.001, "blur $i too close: $d miles" );
	ok( $d <= 1.0, "blur $i too far: $d miles" );
	list( $c, $e ) = ZJM_Privacy::blur( $lat, $lng, "appt-$i", 3.0, 1.5 );
	$d = ZJM_Privacy::miles( $lat, $lng, $c, $e );
	ok( $d >= 1.5 - 0.001 && $d <= 4.5, "city blur $i out of range: $d miles" );
}
ok( ZJM_Privacy::blur( 38.79, -121.23, 'appt-1', 0.5, 0.25 ) === ZJM_Privacy::blur( 38.79, -121.23, 'appt-1', 0.5, 0.25 ), 'blur is stable' );
ok( ZJM_Privacy::blur( 38.79, -121.23, 'appt-1', 0.5, 0.25 ) !== ZJM_Privacy::blur( 38.79, -121.23, 'appt-2', 0.5, 0.25 ), 'jobs at one house get different points' );
ok( ZJM_Privacy::property_tag( 10000 ) === ZJM_Privacy::property_tag( '10000' ), 'property tag ignores type' );
ok( strlen( ZJM_Privacy::property_tag( 10000 ) ) === 24 && false === strpos( ZJM_Privacy::property_tag( 10000 ), '10000' ), 'property tag hides the ID' );

// Encoding matches FieldRoutes: lists as key[], filters as JSON, nulls dropped.
$enc = ZJM_FR_Client::encode( array( 'uploadIDs' => array( 1, 2 ), 'dateAdded' => array( 'operator' => '>', 'value' => '2026-12-05 00:00:00' ), 'x' => null, 'includeData' => 1 ) );
ok( 'uploadIDs%5B%5D=1&uploadIDs%5B%5D=2&dateAdded=%7B%22operator%22%3A%22%3E%22%2C%22value%22%3A%222026-12-05%2000%3A00%3A00%22%7D&includeData=1' === $enc, "encode: $enc" );
ok( array( 12, 34 ) === ZJM_FR_Client::id_list( '12,34' ), 'id_list splits comma strings' );
ok( array( 12, 34 ) === ZJM_FR_Client::id_list( array( '12', '34' ) ), 'id_list keeps arrays' );
ok( array( array( 'uploadID' => '5' ) ) === ZJM_FR_Client::records( array( 'propertyName' => 'documents', 'ignoredParams' => array(), 'documents' => array( array( 'uploadID' => '5' ) ) ), 'document' ), 'records follows propertyName' );
ok( array() === ZJM_FR_Client::records( array( 'ignoredParams' => array( 'x' ) ), 'document' ), 'records never takes ignoredParams' );

// Service mapping: first match wins, skips and switched-off rows give null.
ZJM_Settings::seed_defaults();
$cases = array(
	'General Pest Control'           => 'General Pest Control',
	'Pest Exclusion'                 => 'Rodent Exclusion',
	'Lawn Care Essentials'           => 'Lawn Fertilization and Weed Control',
	'Irrigation Repair'              => 'Sprinkler Repair',
	'Reservice - General Pest'       => null,
	'Leaf Clean Up'                  => null,
	'Bed Bug Treatment'              => 'Bed Bug Treatment',
	'Total Protection BWC'           => 'Bed Weed Control',
	'Something New'                  => null,
);
foreach ( $cases as $in => $want ) {
	ok( ZJM_Settings::public_service( $in ) === $want, "public_service($in)" );
}
ok( ZJM_Settings::is_sensitive( 'Bed Bug Treatment', 'Bed Bug Treatment', false ), 'bed bugs are sensitive' );
ok( ZJM_Settings::is_sensitive( 'Pest Exclusion', 'Rodent Exclusion', true ), 'indoor rodent work is sensitive' );
ok( ! ZJM_Settings::is_sensitive( 'Pest Exclusion', 'Rodent Exclusion', false ), 'outdoor rodent work is not' );

// Address check.
ok( ZJM_Privacy::looks_like_address( 'Sealed gaps at 1234 Oak Ridge Dr today' ), 'finds a street address' );
ok( ! ZJM_Privacy::looks_like_address( 'Sealed 12 entry points around the garage' ), 'a count is not an address' );

// Stat summary: per city, latest date, services most-first; a visit with no known city is left out.
$sum = ZJM_Stats::summarize( array(
	'year'   => 2026,
	'visits' => array( 1 => array( 1, 10, '2026-03-01' ), 2 => array( 1, 11, '2026-05-02' ), 3 => array( 1, 11, '2026-04-01' ), 4 => array( 2, 10, '2026-01-01' ), 5 => array( 9, 10, '2026-06-01' ) ),
	'cities' => array( 1 => 'Rocklin', 2 => 'Roseville' ),
	'types'  => array( 10 => 'General Pest Control', 11 => 'Rodent Exclusion' ),
) );
ok( 3 === $sum['cities']['Rocklin']['total'], 'Rocklin has 3 visits' );
ok( '2026-05-02' === $sum['cities']['Rocklin']['latest'], 'latest visit date' );
ok( array( 'Rodent Exclusion', 'General Pest Control' ) === array_keys( $sum['cities']['Rocklin']['services'] ), 'services most-first' );
ok( 2 === count( $sum['cities'] ), 'no-city visit left out' );

// Google: each job goes to the closest ticked profile; a profile with no pin only when nothing else has one.
$locs = array(
	array( 'path' => 'a', 'title' => 'Rocklin', 'lat' => 38.79, 'lng' => -121.24 ),
	array( 'path' => 'b', 'title' => 'Sacramento', 'lat' => 38.58, 'lng' => -121.49 ),
	array( 'path' => 'c', 'title' => 'No pin', 'lat' => '', 'lng' => '' ),
);
ok( 'Sacramento' === ZJM_GBP::closest( 38.55, -121.45, $locs )['title'], 'Elk Grove-ish point goes to Sacramento' );
ok( 'Rocklin' === ZJM_GBP::closest( 38.80, -121.20, $locs )['title'], 'Loomis-ish point goes to Rocklin' );
ok( 'No pin' === ZJM_GBP::closest( 38.80, -121.20, array( $locs[2] ) )['title'], 'one profile with no pin is still used' );

// Geotag: the point written is the one read back, and nothing else is left in the file.
if ( function_exists( 'imagecreatetruecolor' ) && function_exists( 'exif_read_data' ) ) {
	if ( ! class_exists( 'ZJM_Photos' ) ) {
		function get_attached_file( $id ) { return false; }
		require __DIR__ . '/../includes/class-zjm-photos.php';
	}
	$tmp = tempnam( sys_get_temp_dir(), 'zjm' ) . '.jpg';
	$img = imagecreatetruecolor( 40, 30 );
	imagejpeg( $img, $tmp, 85 );
	imagedestroy( $img );
	ok( ZJM_Photos::has_no_gps( $tmp ), 'plain file has no GPS' );
	ok( ZJM_Photos::geotag( $tmp, 38.79123, -121.23456 ), 'geotag writes' );
	ok( ZJM_Photos::geotag( $tmp, 38.79123, -121.23456 ), 'geotag writes again over its own tag' );
	$ex  = @exif_read_data( $tmp );
	$deg = function ( $parts, $ref ) {
		$v = 0;
		foreach ( $parts as $i => $p ) {
			list( $a, $b ) = explode( '/', $p );
			$v += ( $a / $b ) / pow( 60, $i );
		}
		return in_array( $ref, array( 'S', 'W' ), true ) ? -$v : $v;
	};
	ok( is_array( $ex ) && isset( $ex['GPSLatitude'], $ex['GPSLongitude'] ), 'geotag readable by exif_read_data' );
	if ( is_array( $ex ) && isset( $ex['GPSLatitude'] ) ) {
		ok( abs( $deg( $ex['GPSLatitude'], $ex['GPSLatitudeRef'] ) - 38.79123 ) < 0.00001, 'latitude round-trips' );
		ok( abs( $deg( $ex['GPSLongitude'], $ex['GPSLongitudeRef'] ) + 121.23456 ) < 0.00001, 'longitude round-trips' );
		ok( ! isset( $ex['Make'] ) && ! isset( $ex['DateTimeOriginal'] ), 'no other tags written' );
	}
	ok( false !== @imagecreatefromjpeg( $tmp ), 'tagged file still opens as a picture' );
	unlink( $tmp );
}

echo $fails ? "$fails failed\n" : "all passed\n";
exit( $fails ? 1 : 0 );
