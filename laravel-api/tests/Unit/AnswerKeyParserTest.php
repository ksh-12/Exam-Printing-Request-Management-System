<?php

namespace Tests\Unit;

use App\Services\AnswerKeyParser;
use PHPUnit\Framework\TestCase;

class AnswerKeyParserTest extends TestCase
{
    private const KEY = <<<'TXT'
        EPRMS TEST MATERIAL | SYSTEM INTEGRATION & ARCHITECTURE
        Page 1
        Class / Section: BSIT 3-F3
        Exam Date: November 20, 2026
        50 Questions | 60 Points | Passing: 36/60
        PART I - MULTIPLE CHOICE | 4 points
        1. B
        3. A
        2. C
        4. D
        PART II - TRUE OR FALSE | 2 points
        5. FALSE
        6. TRUE
        PART III - MATCHING TYPE | 2 points
        7. H - Load Balancer
        8. J - Circuit Breaker
        PART IV - IDENTIFICATION | 4 points
        Each correct technical term earns 2 points.
        9. API contract
        Accepted: API contract; Interface contract
        10. Data mapping
        PART V - ENUMERATION | 2 points
        Give 1 point for each valid response.
        11. Give TWO benefits of an API gateway.
        Accept any two: Routing; Rate limiting;
        Request transformation
        Scoring: Any two distinct items.
        SCORING GUIDE
        12. Z
        TXT;

    public function test_it_reads_sections_and_answers_by_question_number(): void
    {
        $parsed = (new AnswerKeyParser())->parse(self::KEY);
        $answers = array_column($parsed['items'], 'answer', 'questionNumber');

        $this->assertSame(
            [['multiple_choice', 4, 1.0, 1, 4], ['true_false', 2, 1.0, 5, 6], ['matching', 2, 1.0, 7, 8], ['identification', 2, 2.0, 9, 10], ['enumeration', 1, 2.0, 11, 11]],
            array_map(fn ($s) => [$s['type'], $s['items'], (float) $s['points'], $s['from'], $s['to']], $parsed['sections']),
        );
        $this->assertSame(['B', 'C', 'A', 'D'], [$answers[1], $answers[2], $answers[3], $answers[4]]);
        $this->assertSame(['F', 'T'], [$answers[5], $answers[6]]);
        $this->assertSame(['H', 'J'], [$answers[7], $answers[8]]);
        $this->assertSame('API contract; Interface contract', $answers[9]);
        $this->assertSame('Data mapping', $answers[10]);
        $this->assertSame('Routing; Rate limiting; Request transformation', $answers[11]);
        $this->assertArrayNotHasKey(12, $answers, 'Lines after the scoring guide are ignored.');
        $this->assertSame(60.0, $parsed['passingPercentage']);
    }

    public function test_it_reads_bare_label_headers_and_inline_accept_lists(): void
    {
        $key = implode("\n", [
            'OFFICIAL ANSWER KEY - FACULTY ONLY',
            'MULTIPLE CHOICE (1-3)',
            '1. C 2. B 3. A',
            'TRUE OR FALSE (4-6)',
            '4. T 5. F 6. T',
            'IDENTIFICATION (7-8) - 1 POINT EACH',
            '7. JSON (Accept: JSON, JavaScript Object Notation)',
            '8. CI/CD (Accept: CI/CD, CICD)',
            'ENUMERATION (9-10) - 1 POINT EACH',
            '9. Sample: Tracking changes (Accept any one: Tracking changes, Collaboration,',
            'Branching, History)',
            '10. Sample: POST (Accept any one: POST)',
        ]);

        $parsed = (new AnswerKeyParser())->parse($key);
        $sections = array_map(fn ($s) => [$s['type'], $s['items'], (float) $s['points'], $s['from'], $s['to']], $parsed['sections']);
        $answers = array_column($parsed['items'], 'answer', 'questionNumber');

        $this->assertSame(
            [['multiple_choice', 3, 1.0, 1, 3], ['true_false', 3, 1.0, 4, 6], ['identification', 2, 1.0, 7, 8], ['enumeration', 2, 1.0, 9, 10]],
            $sections,
        );
        $this->assertSame(['T', 'F', 'T'], [$answers[4], $answers[5], $answers[6]]);
        $this->assertSame('JSON; JavaScript Object Notation', $answers[7]);
        $this->assertSame('Tracking changes; Collaboration; Branching; History', $answers[9]);
        $this->assertSame('POST', $answers[10]);
    }

    public function test_it_reads_simple_numbered_and_bare_letter_keys(): void
    {
        $parser = new AnswerKeyParser();

        $numbered = array_column($parser->parse("1,B\n2,D\n3. A")['items'], 'answer', 'questionNumber');
        $this->assertSame([1 => 'B', 2 => 'D', 3 => 'A'], $numbered);

        $bare = array_column($parser->parse('BDAC')['items'], 'answer', 'questionNumber');
        $this->assertSame([1 => 'B', 2 => 'D', 3 => 'A', 4 => 'C'], $bare);
    }
}
