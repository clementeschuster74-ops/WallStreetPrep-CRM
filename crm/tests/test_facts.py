"""What a posting says about itself. Every sentence here is worded the way a real posting words it."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
from facts import facts  # noqa: E402


def get(field, text, title='2028 Summer Analyst', form=()):
    return facts(title, text, form).get(field, ('',))[0]


class Facts(unittest.TestCase):
    def check(self, field, cases):
        for text, want in cases:
            with self.subTest(text):
                self.assertEqual(get(field, text), want)

    def test_visa(self):
        self.check('Visa sponsorship', [
            ('The firm is not currently hiring individuals for this position who now or in the future require sponsorship for employment visa status.', 'No'),
            ('Legally authorized to work in the U.S. and will not require sponsorship in the future.', 'No'),
            ('You must be work authorized in the United States without the need for employer sponsorship.', 'No'),
            ('We offer visa sponsorship to interns who qualify.', 'Yes'),
            ('Visa sponsorship is decided on a case-by-case basis for applicants.', 'Case by case'),
            ('We will not sponsor applicants for work visas for individuals who are not enrolled in, or do not graduate with, a degree in a STEM field of study.', 'Case by case'),
            ('We will not sponsor applicants for work visas for individuals who are not enrolled in, or do not graduate with, a degree in a field of study that two departments consider to be a STEM field.', 'Case by case'),
            ('We are unable to sponsor candidates who do not have unrestricted work authorization, and a bachelor’s degree is required.', 'No'),
            ('We will not sponsor applicants for work visas; candidates that do not hold U.S. work authorization at graduation from their degree program are not eligible.', 'No'),
            ('The firm will not sponsor work visas or take part in STEM OPT for this position.', 'No'),
            ('Will you now or in the future require sponsorship for employment visa status?', ''),
            ('Will you require immigration sponsorship to begin working here? Examples include, but are not limited to, F-1 OPT and H-1B visas.', ''),
            ('If you have ongoing authorization to work in the United States without employer sponsorship, answer “No.”', ''),
            ('Note, Pell River has the ability to sponsor work authorization.', 'Yes'),
            ('We do not only advise financial sponsors; we hire applicants who like deals.', ''),
            ('We offer visa sponsorship to interns.\nWe cannot offer visa sponsorship to applicants for this role.', ''),
        ])

    def test_class_year_and_gpa(self):
        self.check('Graduating class', [
            ('Anticipated graduation between December 2028 - June 2029', 'December 2028 to June 2029'),
            ('You are graduating between December 2028 and June 2029.', 'December 2028 to June 2029'),
            ('Expected graduation date in December 2028 or May/June 2029', 'December 2028 or May/June 2029'),
            ('Enrolled in a degree program, graduating in Dec. 2028 or Spring 2029', 'Dec 2028 or Spring 2029'),
            ('Students graduating in 2029 who are interested in our 2028 Summer Analyst programs.', 'Class of 2029'),
            ('Graduating December 2028 or later, but no later than June 2029', 'December 2028 or later, but no later than June 2029'),
            ('Graduating in 2029' + ' ' * 60 + 'x', 'Class of 2029'),  # read at once, however many spaces
            ('Rising seniors (class of 2029) at an accredited college', 'Class of 2029'),
            ('Top interns get full-time offers upon graduation.', ''),
        ])
        self.check('Minimum GPA', [('A minimum cumulative GPA of 3.5', '3.5'), ('Strong record (3.5+ GPA on a 4.0 scale)', '3.5'), ('Cumulative GPA of 3.50 or above preferred', '3.5 preferred'), ('Strong record (min 3.7 GPA), preferably in finance', '3.7'), ('Please put your GPA on your resume', ''), ('GPA on a 4.0 scale', '')])
        self.check('Year of study', [('A program for rising seniors.', 'Penultimate year'), ('For penultimate or final year students.', ''), ('Work with junior and senior bankers.', '')])

    def test_pay_for_each_place(self):
        bank = 'NC (Charlotte): $2,115.00 Weekly\nDC (Washington): $2,115.00 Weekl y\nPay Range\n$90,000.00 - $150,000.00'
        states = 'California Range: $40.00/hr - $45.00/hr\nNYC/Long Island/Westchester Range: $36.00/hr - $40.00/hr\nVirginia Range: $28.00/hr - $32.00/hr\nWashington Range: $35.00/hr - $41.00/hr\nWashington DC Range: $34.00/hr - $38.00/hr'
        for text, place, want in (
            (bank, 'New York, NY; Charlotte, NC', '$2,115 a week'), (bank, '', '$2,115 a week'), (bank, 'Washington, DC', '$2,115 a week'),
            (states, 'Richmond, VA', '$28 to $32 an hour'), (states, 'New York, NY', '$36 to $40 an hour'), (states, 'Washington, DC', '$34 to $38 an hour'), (states, 'Seattle, WA', '$35 to $41 an hour'),
            (states, 'Houston, TX', ''), (states, 'Charleston, WV', ''), (states, '', ''), (states, 'Richmond, VA; San Francisco, CA', ''),
        ):
            with self.subTest(place, text=text[:9]):
                self.assertEqual(facts('2028 Summer Analyst', text, (), place).get('Pay', ('',))[0], want)

    def test_pay(self):
        self.check('Pay', [
            ('The annual base salary is $90,000 (USD), prorated for the summer.', '$90,000 a year'),
            ('Salary Range: $115,000 – $125,000', '$115,000 to $125,000 a year'),
            ('California Range: $28/hr - $32/hr', '$28 to $32 an hour'),
            ('$110,000 — $110,000 USD', '$110,000 a year'),
            ('The base salary range for this role is $15,000 to $17,000 per month.', '$15,000 to $17,000 a month'),
            ('We have advised on over $100 billion of deals and pay well.', ''),
            ('Salary: $2,115.38 / week', '$2,115.38 a week'),
            ('Salary: $2,115.38', ''),
            ('Salary: $6,000 in total for the summer', '$6,000 in all'),
            ('Interns get a $5,000 sign-on bonus on top of their pay.', ''),
        ])

    def test_review_tests_and_time(self):
        self.check('Review type', [('Applications will be reviewed on a rolling basis.', 'Rolling'), ('Application deadline: Rolling basis', 'Rolling'), ('We review applications on a non-rolling basis.', 'Fixed window'), ('Applications are not reviewed on a rolling basis.', 'Fixed window'), ('We do not have a deadline and we review on a rolling basis.', 'Rolling'), ('We keep the ball rolling.', '')])
        self.check('Test provider', [('You will receive a link to our pre-interview assessment, Suited.', 'Suited'), ('A video interview powered by HireVue.', 'HireVue'), ('Methods suited to industrial businesses, and a test of character.', '')])
        self.check('Online test', [('You must complete the Suited assessment.', 'Required'), ('We run vendor risk assessments.', '')])
        self.check('Deadline time', [('The application deadline is January 3 at 11:59 PM PST.', '11:59 PM PST'), ('Coffee is at 9 AM.', '')])

    def test_documents(self):
        form = [('Resume/CV', True, ['input_file', 'textarea']), ('Cover Letter', False, ['input_file', 'textarea']), ('Please explain your interest in the group.', True, ['textarea']), ('If yes, give details', True, ['textarea'])]
        self.assertEqual([get(f, '', form=form) for f in ('Cover letter', 'Transcript', 'Written questions')], ['Optional', 'Not asked', 'Required'])
        self.assertEqual(get('Cover letter', 'Please upload a cover letter with your resume.', form=form), 'Required')
        self.assertEqual(get('Cover letter', 'We keep information in your resume and cover letter private.'), '')
        self.assertEqual(facts('2028 Program', ''), {})  # a blank is "it does not say"

    def test_from_the_title(self):
        for title, want in [('2028 Investment Banking Summer Analyst, Real Estate', 'Investment banking: M&A and coverage'), ('2028 Restructuring Summer Analyst', 'Restructuring'), ('Real Estate Intern, Acquisitions', 'Real estate'), ('2028 Summer Analyst', '')]:
            self.assertEqual(get('Track', '', title), want)


if __name__ == '__main__':
    unittest.main()
