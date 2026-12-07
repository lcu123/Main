<?php
/**
 * Hub stat lines from ALL finished FieldRoutes visits, not only the jobs with photos:
 *   "Zest finished 412 visits in Rocklin in 2026, most often for general pest control."
 *   "Latest visit in Rocklin: Dec 5, 2026."
 * plus a short question-and-answer block with FAQPage schema. AI tools quote lines like these for
 * "who does X in Y" questions. No prices, no customer data: only counts per city and service.
 *
 * Read once a day, and only what is new since the last read (a backfill from Jan 1 the first time).
 * A small store keeps one row per visit (visit ID => city, service, date), so a visit read twice counts once.
 *
 *   [zest_job_stats city="rocklin" service="rodent-exclusion"]
 *   [zest_job_faq city="rocklin"]
 */

defined( 'ABSPATH' ) || exit;

class ZJM_Stats {

	const STORE   = 'zjm_stats_store';   // not autoloaded
	const SUMMARY = 'zjm_stats_summary'; // small, read by the shortcodes

	public static function init() {
		add_shortcode( 'zest_job_stats', array( __CLASS__, 'sc_stats' ) );
		add_shortcode( 'zest_job_faq', array( __CLASS__, 'sc_faq' ) );
	}

	/* ---------- Daily read ---------- */

	/**
	 * @return string One line for the pull log.
	 * @throws ZJM_FR_Error
	 */
	public static function refresh( ZJM_FR_Client $fr = null ) {
		if ( ! ZJM_Settings::fr_configured() ) {
			return 'Stats: FieldRoutes keys not set.';
		}
		$fr    = $fr ? $fr : new ZJM_FR_Client();
		$year  = gmdate( 'Y' );
		$store = get_option( self::STORE, array() );
		if ( ! is_array( $store ) || ! isset( $store['year'] ) || $store['year'] !== $year ) {
			$store = array( 'year' => $year, 'since' => $year . '-01-01 00:00:00', 'visits' => array(), 'cities' => array(), 'types' => array() );
		}

		// Two days of overlap, so a visit completed late in the day is never missed; the store keys by visit ID.
		$from = gmdate( 'Y-m-d H:i:s', max( strtotime( $year . '-01-01' ), strtotime( $store['since'] ) - 2 * DAY_IN_SECONDS ) );
		$rows = $fr->search_rows(
			'appointment',
			array(
				'status'        => 1,
				'dateCompleted' => array( 'operator' => '>=', 'value' => $from ),
			),
			'appointmentIDs'
		);

		$new_customers = array();
		$new_types     = array();
		$newest        = $store['since'];
		foreach ( $rows as $a ) {
			$cid  = (int) $a['customerID'];
			$type = (int) $a['type'];
			if ( ! isset( $store['cities'][ $cid ] ) ) {
				$new_customers[ $cid ] = true;
			}
			if ( ! isset( $store['types'][ $type ] ) ) {
				$new_types[ $type ] = true;
			}
			$done = (string) $a['dateCompleted'];
			$newest = $done > $newest ? $done : $newest;
		}
		if ( $new_customers ) {
			foreach ( $fr->get_rows( 'customer', array_keys( $new_customers ), 'customerIDs' ) as $c ) {
				$store['cities'][ (int) $c['customerID'] ] = ucwords( strtolower( trim( (string) $c['city'] ) ) );
			}
		}
		if ( $new_types ) {
			foreach ( $fr->get_rows( 'serviceType', array_keys( $new_types ), 'typeIDs' ) as $t ) {
				$public = ZJM_Settings::public_service( (string) $t['description'] );
				$store['types'][ (int) $t['typeID'] ] = $public ? $public : '';
			}
		}
		foreach ( $rows as $a ) {
			$date = substr( (string) $a['dateCompleted'], 0, 10 );
			if ( substr( $date, 0, 4 ) !== $year ) {
				continue;
			}
			$store['visits'][ (int) $a['appointmentID'] ] = array( (int) $a['customerID'], (int) $a['type'], $date );
		}
		$store['since'] = $newest;
		update_option( self::STORE, $store, false );
		update_option( self::SUMMARY, self::summarize( $store ), false );
		ZJM_Display::changed();
		return sprintf( 'Stats: %d visits read, %d this year in all.', count( $rows ), count( $store['visits'] ) );
	}

	/** city => [ total, latest, services => [name => n] ] for the year. A visit with no known city is left out; one with a hidden service counts toward its city total only. */
	public static function summarize( array $store ) {
		$out = array( 'year' => $store['year'], 'cities' => array() );
		foreach ( $store['visits'] as $v ) {
			list( $cid, $type, $date ) = $v;
			$city = isset( $store['cities'][ $cid ] ) ? $store['cities'][ $cid ] : '';
			if ( '' === $city ) {
				continue;
			}
			if ( ! isset( $out['cities'][ $city ] ) ) {
				$out['cities'][ $city ] = array( 'total' => 0, 'latest' => '', 'services' => array() );
			}
			$row = &$out['cities'][ $city ];
			$row['total']++;
			$row['latest'] = max( $row['latest'], $date );
			$svc           = isset( $store['types'][ $type ] ) ? $store['types'][ $type ] : '';
			if ( '' !== $svc ) {
				$row['services'][ $svc ] = isset( $row['services'][ $svc ] ) ? $row['services'][ $svc ] + 1 : 1;
			}
			unset( $row );
		}
		foreach ( $out['cities'] as &$row ) {
			arsort( $row['services'] );
		}
		unset( $row );
		return $out;
	}

	/* ---------- Shortcodes ---------- */

	private static function city_row( $city ) {
		$sum = get_option( self::SUMMARY, array() );
		foreach ( isset( $sum['cities'] ) ? $sum['cities'] : array() as $name => $row ) {
			if ( 0 === strcasecmp( $name, trim( $city ) ) || sanitize_title( $name ) === sanitize_title( $city ) ) {
				return array( $name, $row, $sum['year'] );
			}
		}
		return array( '', null, '' );
	}

	private static function service_name( $att ) {
		foreach ( ZJM_Settings::get( 'service_map' ) as $rule ) {
			if ( 'skip' !== $rule['public'] && ( 0 === strcasecmp( $rule['public'], trim( $att ) ) || sanitize_title( $rule['public'] ) === sanitize_title( $att ) ) ) {
				return $rule['public'];
			}
		}
		return '';
	}

	/** The stat lines as plain sentences. Empty when there is too little to say. */
	public static function lines( $city, $service = '' ) {
		list( $name, $row, $year ) = self::city_row( $city );
		$min = (int) ZJM_Settings::get( 'min_jobs' );
		if ( ! $row || $row['total'] < $min ) {
			return array();
		}
		$lines = array();
		$svc   = self::service_name( $service );
		if ( $svc ) {
			$n = isset( $row['services'][ $svc ] ) ? $row['services'][ $svc ] : 0;
			if ( $n >= $min ) {
				$lines[] = sprintf( 'Zest finished %1$d %2$s jobs in %3$s in %4$s.', $n, strtolower( $svc ), $name, $year );
			}
		} else {
			$top     = array_slice( array_keys( $row['services'] ), 0, 1 );
			$lines[] = sprintf( 'Zest finished %1$d visits in %2$s in %3$s%4$s.', $row['total'], $name, $year, $top ? ', most often for ' . strtolower( $top[0] ) : '' );
		}
		if ( $row['latest'] ) {
			$lines[] = sprintf( 'Latest visit in %1$s: %2$s.', $name, date_i18n( 'M j, Y', strtotime( $row['latest'] ) ) );
		}
		return $lines;
	}

	public static function sc_stats( $atts ) {
		$a     = shortcode_atts( array( 'city' => '', 'service' => '' ), $atts, 'zest_job_stats' );
		$lines = self::lines( $a['city'], $a['service'] );
		if ( ! $lines ) {
			return '';
		}
		$html = '<ul class="zjm-stats">';
		foreach ( $lines as $l ) {
			$html .= '<li>' . esc_html( $l ) . '</li>';
		}
		return $html . '</ul>';
	}

	/** Question and answer pairs for a city, from the counts only. */
	public static function faq( $city ) {
		list( $name, $row, $year ) = self::city_row( $city );
		$min = (int) ZJM_Settings::get( 'min_jobs' );
		if ( ! $row || $row['total'] < $min ) {
			return array();
		}
		$qa   = array();
		$qa[] = array(
			sprintf( 'Does Zest Lawn & Pest work in %s?', $name ),
			sprintf( 'Yes. Zest finished %1$d visits in %2$s in %3$s. The latest was on %4$s.', $row['total'], $name, $year, date_i18n( 'F j, Y', strtotime( $row['latest'] ) ) ),
		);
		$top = array_filter(
			array_slice( $row['services'], 0, 3, true ),
			function ( $n ) use ( $min ) {
				return $n >= $min;
			}
		);
		if ( $top ) {
			$parts = array();
			foreach ( $top as $svc => $n ) {
				$parts[] = strtolower( $svc ) . ' (' . $n . ')';
			}
			$qa[] = array(
				sprintf( 'What does Zest do most in %s?', $name ),
				sprintf( 'In %1$s so far, the most common jobs in %2$s were %3$s.', $year, $name, self::join( $parts ) ),
			);
			foreach ( $top as $svc => $n ) {
				$qa[] = array(
					sprintf( 'Does Zest do %1$s in %2$s?', strtolower( $svc ), $name ),
					sprintf( 'Yes. Zest finished %1$d %2$s jobs in %3$s in %4$s.', $n, strtolower( $svc ), $name, $year ),
				);
			}
		}
		return $qa;
	}

	public static function sc_faq( $atts ) {
		$a  = shortcode_atts( array( 'city' => '', 'heading' => 'h3' ), $atts, 'zest_job_faq' );
		$qa = self::faq( $a['city'] );
		if ( ! $qa ) {
			return '';
		}
		$h      = in_array( $a['heading'], array( 'h2', 'h3', 'h4' ), true ) ? $a['heading'] : 'h3';
		$html   = '<div class="zjm-faq">';
		$schema = array();
		foreach ( $qa as $pair ) {
			$html    .= '<' . $h . '>' . esc_html( $pair[0] ) . '</' . $h . '><p>' . esc_html( $pair[1] ) . '</p>';
			$schema[] = array(
				'@type'          => 'Question',
				'name'           => $pair[0],
				'acceptedAnswer' => array( '@type' => 'Answer', 'text' => $pair[1] ),
			);
		}
		$html .= '</div>';
		$json  = wp_json_encode( array( '@context' => 'https://schema.org', '@type' => 'FAQPage', 'mainEntity' => $schema ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG );
		return $html . '<script type="application/ld+json">' . $json . '</script>';
	}

	private static function join( array $parts ) {
		if ( count( $parts ) < 2 ) {
			return implode( '', $parts );
		}
		$last = array_pop( $parts );
		return implode( ', ', $parts ) . ' and ' . $last;
	}
}
