<?php
/**
 * Once a day:
 *  - a job left pending more than 30 days is rejected and its photos deleted, so old customer photos don't pile up;
 *  - an optional Slack note says how many jobs are waiting (webhook in wp-config: ZJM_SLACK_WEBHOOK);
 *  - the hub stat lines are brought up to date from FieldRoutes.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_Daily {

	const HOOK       = 'zjm_daily';
	const STALE_DAYS = 30;

	public static function init() {
		add_action( self::HOOK, array( __CLASS__, 'run' ) );
		add_action( 'admin_init', array( __CLASS__, 'ensure_scheduled' ) ); // sites that activated before this existed
	}

	public static function ensure_scheduled() {
		if ( ! wp_next_scheduled( self::HOOK ) ) {
			// 5 a.m. site time, before the office opens.
			$at = strtotime( 'tomorrow 05:00', current_time( 'timestamp' ) ) - (int) ( get_option( 'gmt_offset' ) * HOUR_IN_SECONDS );
			wp_schedule_event( $at, 'daily', self::HOOK );
		}
	}

	public static function run() {
		$notes   = array();
		$notes[] = self::reject_stale();
		$notes[] = self::slack_note();
		try {
			$notes[] = ZJM_Stats::refresh();
		} catch ( Exception $e ) {
			$notes[] = 'Stats: ' . $e->getMessage();
		}
		update_option( 'zjm_daily_last', array( 'at' => current_time( 'mysql' ), 'notes' => array_values( array_filter( $notes ) ) ), false );
	}

	public static function reject_stale() {
		$old = get_posts(
			array(
				'post_type'      => ZJM_Post_Types::TYPE,
				'post_status'    => array( 'pending', 'draft' ),
				'posts_per_page' => 200,
				'fields'         => 'ids',
				'date_query'     => array( array( 'before' => self::STALE_DAYS . ' days ago', 'column' => 'post_date_gmt' ) ),
			)
		);
		foreach ( $old as $id ) {
			ZJM_Photos::delete_for_job( $id );
			update_post_meta( $id, '_zjm_reject_reason', 'Waited more than ' . self::STALE_DAYS . ' days; rejected automatically.' );
			wp_update_post( array( 'ID' => $id, 'post_status' => 'zjm_rejected' ) );
		}
		return $old ? sprintf( '%d jobs waited over %d days and were rejected.', count( $old ), self::STALE_DAYS ) : '';
	}

	public static function slack_note() {
		if ( ! defined( 'ZJM_SLACK_WEBHOOK' ) || ! ZJM_SLACK_WEBHOOK ) {
			return '';
		}
		$counts  = wp_count_posts( ZJM_Post_Types::TYPE );
		$waiting = (int) $counts->pending + (int) $counts->draft;
		if ( ! $waiting ) {
			return '';
		}
		$oldest = get_posts( array( 'post_type' => ZJM_Post_Types::TYPE, 'post_status' => array( 'pending', 'draft' ), 'posts_per_page' => 1, 'orderby' => 'date', 'order' => 'ASC' ) );
		$days   = $oldest ? (int) floor( ( time() - get_post_time( 'U', true, $oldest[0] ) ) / DAY_IN_SECONDS ) : 0;
		$text   = sprintf(
			'%1$d job%2$s waiting for review on the website%3$s. %4$s',
			$waiting,
			1 === $waiting ? '' : 's',
			$days > 0 ? sprintf( ', the oldest for %d day%s', $days, 1 === $days ? '' : 's' ) : '',
			admin_url( 'admin.php?page=' . ZJM_Admin::SLUG )
		);
		$resp   = wp_remote_post( ZJM_SLACK_WEBHOOK, array( 'timeout' => 15, 'headers' => array( 'Content-Type' => 'application/json' ), 'body' => wp_json_encode( array( 'text' => $text ) ) ) );
		return is_wp_error( $resp ) ? 'Slack note failed: ' . $resp->get_error_message() : 'Slack note sent.';
	}
}
