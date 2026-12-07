<?php
/**
 * "Write with AI" on the review screen: Claude drafts the title, write-up, alt text and Google post
 * from the office's quick notes, the job facts and the chosen photos. The office edits and approves; nothing
 * is published by this class.
 *
 * Key and model live in wp-config.php:
 *   define( 'ZJM_ANTHROPIC_API_KEY', 'sk-ant-...' );
 *   define( 'ZJM_AI_MODEL', 'claude-opus-5-5' );   // optional, this is the default
 *
 * Raw HTTP through wp_remote_post on purpose: the plugin is installed as one uploaded zip on shared hosting,
 * with no Composer, and bundling the PHP SDK's HTTP stack risks clashing with other plugins' copies of it.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_AI {

	const API         = 'https://api.anthropic.com/v1/messages';
	const API_VERSION = '2026-10-21';
	const MAX_PHOTOS  = 4;    // photos sent per draft; enough to see the job, keeps the cost near 5 cents
	const PHOTO_EDGE  = 1024; // longest side sent, in pixels
	const USAGE_OPT   = 'zjm_ai_usage';

	/** Dollars per million tokens, for the running cost shown in Settings. Claude Opus 5.5. */
	const PRICE_IN  = 4.0;
	const PRICE_OUT = 20.0;

	public static function init() {
		add_action( 'wp_ajax_zjm_ai_write', array( __CLASS__, 'ajax' ) );
	}

	public static function configured() {
		return defined( 'ZJM_ANTHROPIC_API_KEY' ) && '' !== ZJM_ANTHROPIC_API_KEY;
	}

	public static function model() {
		return defined( 'ZJM_AI_MODEL' ) && ZJM_AI_MODEL ? ZJM_AI_MODEL : 'claude-opus-5-5';
	}

	public static function default_rules() {
		return "Plain, friendly words a homeowner uses. Short sentences.\nNo prices, discounts or guarantees.\nNo words like: best, top-rated, #1, cheapest, amazing, revolutionary.\nSay \"we\" for Zest.";
	}

	/* ---------- AJAX from the review screen ---------- */

	public static function ajax() {
		$id = isset( $_POST['job'] ) ? (int) $_POST['job'] : 0;
		if ( ! current_user_can( ZJM_CAP ) || ! check_ajax_referer( 'zjm_ai_' . $id, 'nonce', false ) ) {
			wp_send_json_error( array( 'message' => 'Not allowed.' ), 403 );
		}
		$p      = wp_unslash( $_POST );
		$photos = array_map( 'intval', isset( $p['photos'] ) ? (array) $p['photos'] : array() );
		$input  = array(
			'notes'        => sanitize_textarea_field( isset( $p['notes'] ) ? $p['notes'] : '' ),
			'service'      => sanitize_text_field( isset( $p['service'] ) ? $p['service'] : '' ),
			'fr_service'   => (string) get_post_meta( $id, '_zjm_fr_service_desc', true ),
			'neighborhood' => sanitize_text_field( isset( $p['neighborhood'] ) ? $p['neighborhood'] : '' ),
			'city'         => sanitize_text_field( isset( $p['city'] ) ? $p['city'] : '' ),
			'home_type'    => sanitize_text_field( isset( $p['home_type'] ) ? $p['home_type'] : '' ),
			'where'        => sanitize_text_field( isset( $p['where'] ) ? $p['where'] : '' ),
			'pests'        => sanitize_text_field( isset( $p['pests'] ) ? $p['pests'] : '' ),
			'visit_date'   => (string) get_post_meta( $id, 'zjm_visit_date', true ),
		);
		$allowed = array_map( 'intval', (array) get_post_meta( $id, '_zjm_all_photo_ids', true ) );
		$photos  = array_values( array_intersect( $photos, $allowed ) );

		try {
			$draft = self::draft( $input, $photos );
		} catch ( Exception $e ) {
			wp_send_json_error( array( 'message' => $e->getMessage() ) );
		}
		update_post_meta( $id, '_zjm_ai_used', current_time( 'mysql' ) );
		wp_send_json_success( $draft );
	}

	/* ---------- The call ---------- */

	/**
	 * @param array $in     Job facts and the office's quick notes.
	 * @param int[] $photos Attachment IDs, cover first.
	 * @return array title, writeup, gbp_text, pests, where, home_type, alt (photo ID => text), warnings.
	 * @throws Exception
	 */
	public static function draft( array $in, array $photos ) {
		if ( ! self::configured() ) {
			throw new Exception( 'The Claude API key is not in wp-config.php (ZJM_ANTHROPIC_API_KEY).' );
		}

		$content = array();
		$sent    = array();
		foreach ( array_slice( $photos, 0, self::MAX_PHOTOS ) as $n => $pid ) {
			$data = self::photo_base64( $pid );
			if ( ! $data ) {
				continue;
			}
			$sent[]    = $pid;
			$content[] = array( 'type' => 'text', 'text' => 'Photo ' . ( $n + 1 ) . ' (id ' . $pid . ')' . ( 0 === $n ? ', the cover' : '' ) . ':' );
			$content[] = array( 'type' => 'image', 'source' => array( 'type' => 'base64', 'media_type' => 'image/jpeg', 'data' => $data ) );
		}
		$content[] = array( 'type' => 'text', 'text' => self::job_text( $in, $sent ) );

		$body = array(
			'model'         => self::model(),
			'max_tokens'    => 16000,
			'system'        => self::system_prompt(),
			'messages'      => array( array( 'role' => 'user', 'content' => $content ) ),
			'output_config' => array(
				'effort' => 'medium',
				'format' => array( 'type' => 'json_schema', 'schema' => self::schema() ),
			),
			'fallbacks'     => 'default', // a declined request is re-run on Anthropic's chosen fallback model
		);

		$resp = wp_remote_post(
			self::API,
			array(
				'timeout' => 120,
				'headers' => array(
					'content-type'      => 'application/json',
					'x-api-key'         => ZJM_ANTHROPIC_API_KEY,
					'anthropic-version' => self::API_VERSION,
					'anthropic-beta'    => 'server-side-fallback-2026-07-01',
				),
				'body'    => wp_json_encode( $body ),
			)
		);
		if ( is_wp_error( $resp ) ) {
			throw new Exception( 'Could not reach Claude: ' . $resp->get_error_message() );
		}
		$code = (int) wp_remote_retrieve_response_code( $resp );
		$data = json_decode( wp_remote_retrieve_body( $resp ), true );
		if ( 200 !== $code || ! is_array( $data ) ) {
			$msg = is_array( $data ) && isset( $data['error']['message'] ) ? $data['error']['message'] : 'HTTP ' . $code;
			if ( 429 === $code || 529 === $code ) {
				$msg = 'Claude is busy right now. Try again in a minute.';
			} elseif ( 401 === $code ) {
				$msg = 'The Claude API key was refused. Check ZJM_ANTHROPIC_API_KEY.';
			}
			throw new Exception( $msg );
		}
		self::add_usage( isset( $data['usage'] ) ? $data['usage'] : array() );

		$stop = isset( $data['stop_reason'] ) ? $data['stop_reason'] : '';
		if ( 'refusal' === $stop ) {
			throw new Exception( 'Claude declined to write this one. Write it by hand.' );
		}
		if ( 'max_tokens' === $stop ) {
			throw new Exception( 'The draft was cut off. Try again.' );
		}
		$text = '';
		foreach ( (array) $data['content'] as $block ) {
			if ( isset( $block['type'] ) && 'text' === $block['type'] ) {
				$text .= $block['text'];
			}
		}
		$out = json_decode( $text, true );
		if ( ! is_array( $out ) ) {
			throw new Exception( 'The draft came back in a form the plugin could not read. Try again.' );
		}
		return self::clean( $out, $sent );
	}

	/** Strict schema: Claude must return exactly these fields. */
	public static function schema() {
		return array(
			'type'                 => 'object',
			'additionalProperties' => false,
			'required'             => array( 'title', 'writeup', 'gbp_text', 'pests', 'where', 'home_type', 'alt_texts', 'warnings' ),
			'properties'           => array(
				'title'     => array( 'type' => 'string', 'description' => '"{Service} in {Neighborhood}, {City}", or "{Service} in {City}" when the neighborhood is the city.' ),
				'writeup'   => array( 'type' => 'string', 'description' => '2 to 4 sentences: the problem, what we did, the result.' ),
				'gbp_text'  => array( 'type' => 'string', 'description' => 'Google Business post, under 300 characters.' ),
				'pests'     => array( 'type' => 'array', 'items' => array( 'type' => 'string' ), 'description' => 'Pests or problems treated, 0 to 3, lower case, e.g. "roof rats", "crabgrass". Only ones the notes or photos show.' ),
				'where'     => array( 'type' => 'string', 'enum' => array( '', 'Outside', 'Inside and outside', 'Inside', 'Yard', 'Attic', 'Crawl space', 'Garage' ) ),
				'home_type' => array( 'type' => 'string', 'enum' => array( '', 'Single-family home', 'Townhome', 'Duplex', 'Business' ) ),
				'alt_texts' => array(
					'type'  => 'array',
					'items' => array(
						'type'                 => 'object',
						'additionalProperties' => false,
						'required'             => array( 'photo_id', 'alt' ),
						'properties'           => array(
							'photo_id' => array( 'type' => 'integer' ),
							'alt'      => array( 'type' => 'string', 'description' => 'What the photo shows and the city, under 125 characters.' ),
						),
					),
				),
				'warnings'  => array( 'type' => 'array', 'items' => array( 'type' => 'string' ), 'description' => 'Privacy problems seen in a photo: a face, house number, license plate, street sign, mail with a name. Name the photo. Empty when none.' ),
			),
		);
	}

	private static function system_prompt() {
		$rules = (string) ZJM_Settings::get( 'ai_rules' );
		return "You write short job cards for Zest Lawn & Pest, a lawn care and pest control company in the Sacramento area. "
			. "Each card shows one finished visit on the company's website, so neighbors can see real work done near them.\n\n"
			. "Write only what the office notes, the job facts or the photos show. Do not invent counts, products, pests or results. "
			. "When the notes are thin, stay general and true (\"We treated the outside of the home for ants\") rather than adding detail.\n\n"
			. "Privacy comes first: never write a customer name, street, house number or anything that points to one home. "
			. "Name only the neighborhood and city given. If a photo shows a face, a house number, a license plate, a street sign or mail with a name, list it in warnings.\n\n"
			. "House style:\n" . ( '' !== trim( $rules ) ? $rules : self::default_rules() );
	}

	private static function job_text( array $in, array $sent ) {
		$lines = array(
			'Service: ' . $in['service'] . ( $in['fr_service'] ? ' (office name: ' . $in['fr_service'] . ')' : '' ),
			'Neighborhood: ' . ( $in['neighborhood'] ? $in['neighborhood'] : $in['city'] ),
			'City: ' . $in['city'] . ', CA',
			'Visit date: ' . $in['visit_date'],
			'Home type: ' . ( $in['home_type'] ? $in['home_type'] : 'not set' ),
			'Where: ' . ( $in['where'] ? $in['where'] : 'not set' ),
			'Pests the office named: ' . ( $in['pests'] ? $in['pests'] : 'none' ),
			'',
			'Office notes from the visit:',
			'' !== trim( $in['notes'] ) ? $in['notes'] : '(none: write from the photos and facts only)',
			'',
			$sent ? 'Write alt text for photo ids: ' . implode( ', ', $sent ) . '.' : 'No photos were sent; return an empty alt_texts list.',
		);
		return implode( "\n", $lines );
	}

	/** Final checks: lengths, and nothing that looks like an address gets through. */
	private static function clean( array $o, array $sent ) {
		$alt = array();
		foreach ( (array) $o['alt_texts'] as $a ) {
			if ( isset( $a['photo_id'], $a['alt'] ) && in_array( (int) $a['photo_id'], $sent, true ) ) {
				$alt[ (int) $a['photo_id'] ] = sanitize_text_field( mb_substr( $a['alt'], 0, 125 ) );
			}
		}
		$warnings = array_map( 'sanitize_text_field', (array) $o['warnings'] );
		foreach ( array( 'title', 'writeup', 'gbp_text' ) as $k ) {
			if ( ZJM_Privacy::looks_like_address( $o[ $k ] ) ) {
				$warnings[] = 'The draft ' . ( 'gbp_text' === $k ? 'Google post' : $k ) . ' looks like it names a street. Fix it before approving.';
			}
		}
		return array(
			'title'     => sanitize_text_field( $o['title'] ),
			'writeup'   => sanitize_textarea_field( $o['writeup'] ),
			'gbp_text'  => sanitize_textarea_field( mb_substr( $o['gbp_text'], 0, 300 ) ),
			'pests'     => implode( ', ', array_map( 'sanitize_text_field', (array) $o['pests'] ) ),
			'where'     => sanitize_text_field( $o['where'] ),
			'home_type' => sanitize_text_field( $o['home_type'] ),
			'alt'       => $alt,
			'warnings'  => $warnings,
		);
	}

	/** The photo shrunk to 1024 px as base64 JPEG, or '' when it cannot be read. */
	private static function photo_base64( $pid ) {
		$file = get_attached_file( $pid );
		if ( ! $file || ! file_exists( $file ) ) {
			return '';
		}
		$editor = wp_get_image_editor( $file );
		if ( is_wp_error( $editor ) ) {
			return '';
		}
		$editor->resize( self::PHOTO_EDGE, self::PHOTO_EDGE, false );
		$editor->set_quality( 80 );
		if ( ! function_exists( 'wp_tempnam' ) ) {
			require_once ABSPATH . 'wp-admin/includes/file.php';
		}
		$tmp   = wp_tempnam( 'zjm-ai' ) . '.jpg';
		$saved = $editor->save( $tmp, 'image/jpeg' );
		if ( is_wp_error( $saved ) || empty( $saved['path'] ) ) {
			return '';
		}
		$data = base64_encode( (string) file_get_contents( $saved['path'] ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		wp_delete_file( $saved['path'] );
		wp_delete_file( $tmp );
		return $data;
	}

	/* ---------- Cost ---------- */

	private static function add_usage( array $u ) {
		$month = gmdate( 'Y-m' );
		$all   = (array) get_option( self::USAGE_OPT, array() );
		$row   = isset( $all[ $month ] ) ? $all[ $month ] : array( 'drafts' => 0, 'in' => 0, 'out' => 0 );
		$row['drafts']++;
		$row['in']  += (int) ( isset( $u['input_tokens'] ) ? $u['input_tokens'] : 0 ) + (int) ( isset( $u['cache_read_input_tokens'] ) ? $u['cache_read_input_tokens'] : 0 ) + (int) ( isset( $u['cache_creation_input_tokens'] ) ? $u['cache_creation_input_tokens'] : 0 );
		$row['out'] += (int) ( isset( $u['output_tokens'] ) ? $u['output_tokens'] : 0 );
		$all[ $month ] = $row;
		update_option( self::USAGE_OPT, array_slice( $all, -12, null, true ), false );
	}

	/** "This month: 42 drafts, about $2.10". Fallback runs bill at their own model's rate, so this is an estimate. */
	public static function usage_line() {
		$all = (array) get_option( self::USAGE_OPT, array() );
		$row = isset( $all[ gmdate( 'Y-m' ) ] ) ? $all[ gmdate( 'Y-m' ) ] : array( 'drafts' => 0, 'in' => 0, 'out' => 0 );
		$usd = $row['in'] / 1e6 * self::PRICE_IN + $row['out'] / 1e6 * self::PRICE_OUT;
		return sprintf( 'This month: %d drafts, about $%.2f.', $row['drafts'], $usd );
	}
}
