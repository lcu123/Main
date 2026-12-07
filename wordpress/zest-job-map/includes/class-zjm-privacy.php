<?php
/**
 * Blurs a property's map point so no visitor can tell which house a job was at.
 * Only the blurred point is ever saved in WordPress; the true point stays in memory for one pull.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_Privacy {

	const MILES_PER_DEG_LAT = 69.0;

	/**
	 * Snap to a grid cell about $cell_miles wide, nudge by a fixed amount per job, and make sure the result
	 * is at least $min_miles from the true point.
	 *
	 * @param float  $lat        True latitude.
	 * @param float  $lng        True longitude.
	 * @param string $job_key    Stable per-job key (the FieldRoutes visit ID): the same job always lands on the same point.
	 * @param float  $cell_miles Grid size.
	 * @param float  $min_miles  Least distance from the true point.
	 * @return array{0: float, 1: float}
	 */
	public static function blur( $lat, $lng, $job_key, $cell_miles, $min_miles ) {
		$lat = (float) $lat;
		$lng = (float) $lng;

		$dlat = $cell_miles / self::MILES_PER_DEG_LAT;
		$dlng = $dlat / max( 0.2, cos( deg2rad( $lat ) ) );

		// Centre of the grid cell the point falls in.
		$out_lat = ( floor( $lat / $dlat ) + 0.5 ) * $dlat;
		$out_lng = ( floor( $lng / $dlng ) + 0.5 ) * $dlng;

		// Fixed per-job nudge, up to 40% of a cell, from a keyed hash: not guessable, never changes.
		$h        = hash_hmac( 'sha256', 'zjm-blur|' . $job_key, self::secret() );
		$out_lat += ( hexdec( substr( $h, 0, 8 ) ) / 0xFFFFFFFF - 0.5 ) * 0.8 * $dlat;
		$out_lng += ( hexdec( substr( $h, 8, 8 ) ) / 0xFFFFFFFF - 0.5 ) * 0.8 * $dlng;

		// Never closer than the minimum: push straight away from the true point if needed.
		$dist = self::miles( $lat, $lng, $out_lat, $out_lng );
		if ( $dist < $min_miles ) {
			$angle = ( hexdec( substr( $h, 16, 8 ) ) / 0xFFFFFFFF ) * 2 * M_PI;
			if ( $dist > 0.0001 ) {
				$angle = atan2( ( $out_lat - $lat ) * self::MILES_PER_DEG_LAT, ( $out_lng - $lng ) * self::MILES_PER_DEG_LAT * cos( deg2rad( $lat ) ) );
			}
			$push    = $min_miles * 1.1;
			$out_lat = $lat + ( $push * sin( $angle ) ) / self::MILES_PER_DEG_LAT;
			$out_lng = $lng + ( $push * cos( $angle ) ) / ( self::MILES_PER_DEG_LAT * max( 0.2, cos( deg2rad( $lat ) ) ) );
		}

		return array( round( $out_lat, 5 ), round( $out_lng, 5 ) );
	}

	/** Distance in miles (haversine). */
	public static function miles( $lat1, $lng1, $lat2, $lng2 ) {
		$r    = 3958.8;
		$dlat = deg2rad( $lat2 - $lat1 );
		$dlng = deg2rad( $lng2 - $lng1 );
		$a    = sin( $dlat / 2 ) ** 2 + cos( deg2rad( $lat1 ) ) * cos( deg2rad( $lat2 ) ) * sin( $dlng / 2 ) ** 2;
		return 2 * $r * asin( min( 1, sqrt( $a ) ) );
	}

	/** Key for the per-job nudge and the property hash. Comes from the site's own salts. */
	public static function secret() {
		return function_exists( 'wp_salt' ) ? wp_salt( 'auth' ) . 'zjm' : 'zjm-test-secret';
	}

	/**
	 * A one-way tag for a property, so repeat visits and "skip this property" work
	 * without saving the address. Built from the FieldRoutes customer ID.
	 */
	public static function property_tag( $customer_id ) {
		return substr( hash_hmac( 'sha256', 'zjm-prop|' . (int) $customer_id, self::secret() ), 0, 24 );
	}

	/** True when a typed text names a street or a house number, a cheap check on top of the office's tick box. */
	public static function looks_like_address( $text ) {
		return (bool) preg_match( '/\b\d{2,6}\s+[A-Za-z][A-Za-z ]{1,30}\b(st|street|ave|avenue|way|dr|drive|ct|court|ln|lane|rd|road|blvd|cir|circle|pl|place)\b/i', (string) $text );
	}
}
